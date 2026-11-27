import sqlite3
import time
import secrets
import re
from datetime import datetime, timezone, timedelta
from contextlib import contextmanager
from urllib.parse import urlsplit

RETENTION_DAYS = 90


def classify(ua):
    ua = ua.lower()
    if re.search(r'bot|crawler|spider|headless|preview|slurp|curl|wget', ua):
        return None
    if 'ipad' in ua or ('android' in ua and 'mobile' not in ua):
        device = 'Tablette'
    elif any(x in ua for x in ('mobile', 'iphone', 'ipod', 'windows phone')):
        device = 'Mobile'
    else:
        device = 'Ordinateur' if ua else 'Autre'
    os = next((name for key, name in [('windows phone','Windows Phone'),('android','Android'),('iphone','iOS'),('ipad','iPadOS'),('ipod','iOS'),('cros','ChromeOS'),('windows','Windows'),('macintosh','macOS'),('linux','Linux')] if key in ua), 'Autre')
    browser = next((name for keys, name in [(('edg/', 'edga/', 'edgios/'),'Edge'),(('opr/', 'opera', 'opios/'),'Opera'),(('samsungbrowser/',),'Samsung Internet'),(('firefox/', 'fxios/'),'Firefox'),(('chrome/', 'crios/', 'chromium/'),'Chrome'),(('safari/',),'Safari')] if any(key in ua for key in keys)), 'Autre')
    return browser, os, device


def source_domain(value):
    try:
        u = urlsplit(value[:2048]); host = u.hostname or ''
        if u.scheme in ('http','https') and re.fullmatch(r'[a-zA-Z0-9.-]{1,253}', host):
            return host.lower().removeprefix('www.')
    except (TypeError, ValueError):
        pass
    return 'Direct / inconnu'


class Analytics:
    def __init__(self, path):
        self.path = path
        with self.db() as db:
            db.execute('PRAGMA journal_mode=WAL')
            db.executescript('''CREATE TABLE IF NOT EXISTS visits (
                id TEXT PRIMARY KEY, started INTEGER NOT NULL, last_seen INTEGER NOT NULL,
                seconds INTEGER NOT NULL DEFAULT 0, entered INTEGER NOT NULL DEFAULT 0,
                browser TEXT NOT NULL, os TEXT NOT NULL, device TEXT NOT NULL, source TEXT NOT NULL,
                clicks INTEGER NOT NULL DEFAULT 0, plays INTEGER NOT NULL DEFAULT 0, shares INTEGER NOT NULL DEFAULT 0);
                CREATE INDEX IF NOT EXISTS visits_started ON visits(started);
                CREATE TABLE IF NOT EXISTS clicks (visit TEXT NOT NULL REFERENCES visits(id) ON DELETE CASCADE,
                label TEXT NOT NULL, domain TEXT NOT NULL, count INTEGER NOT NULL DEFAULT 1,
                PRIMARY KEY (visit,label,domain));''')

    @contextmanager
    def db(self):
        db = sqlite3.connect(self.path, timeout=5)
        try:
            db.row_factory = sqlite3.Row
            db.execute('PRAGMA foreign_keys=ON')
            with db:
                yield db
        finally:
            db.close()

    def start(self, ua, source, now=None):
        dimensions = classify(ua)
        if dimensions is None:
            return None
        now = int(time.time() if now is None else now)
        token = secrets.token_hex(24)
        with self.db() as db:
            db.execute('BEGIN IMMEDIATE')
            db.execute('DELETE FROM visits WHERE started < ?', (now-RETENTION_DAYS*86400,))
            if db.execute('SELECT COUNT(*) FROM visits WHERE started >= ?', (now-60,)).fetchone()[0] >= 600:
                return None
            if db.execute('SELECT COUNT(*) FROM visits').fetchone()[0] >= 100000:
                return None
            db.execute('INSERT INTO visits (id,started,last_seen,browser,os,device,source) VALUES (?,?,?,?,?,?,?)', (token,now,now,*dimensions,source_domain(source)))
        return token

    def event(self, token, kind, seconds, link=None, now=None):
        if not isinstance(token,str) or not re.fullmatch(r'[a-f0-9]{48}',token) or type(seconds) is not int or seconds < 0 or kind not in ('heartbeat','hidden','enter','click','play','share'):
            return False
        now = int(time.time() if now is None else now)
        with self.db() as db:
            db.execute('BEGIN IMMEDIATE')
            row = db.execute('SELECT * FROM visits WHERE id=?',(token,)).fetchone()
            if not row or now-row['started'] > 86400:
                return False
            elapsed = max(0,now-row['started'])
            duration = max(row['seconds'],min(seconds,elapsed+2,14400))
            last_seen = 0 if kind == 'hidden' else now
            db.execute('UPDATE visits SET seconds=?,last_seen=? WHERE id=?',(duration,last_seen,token))
            if kind=='enter':
                db.execute('UPDATE visits SET entered=1 WHERE id=?',(token,))
            elif kind=='click' and link and row['clicks'] < 200:
                db.execute('UPDATE visits SET clicks=clicks+1 WHERE id=?',(token,))
                db.execute('INSERT INTO clicks (visit,label,domain) VALUES (?,?,?) ON CONFLICT(visit,label,domain) DO UPDATE SET count=count+1',(token,*link))
            elif kind in ('play','share'):
                field = 'plays' if kind=='play' else 'shares'
                if row[field]<200:
                    db.execute(f'UPDATE visits SET {field}={field}+1 WHERE id=?',(token,))
        return True

    def summary(self, days, now=None):
        days = max(1,min(RETENTION_DAYS,int(days)))
        now = int(time.time() if now is None else now)
        today = datetime.fromtimestamp(now,timezone.utc).replace(hour=0,minute=0,second=0,microsecond=0)
        first = today-timedelta(days=days-1)
        cutoff = int(first.timestamp())
        with self.db() as db:
            db.execute('DELETE FROM visits WHERE started < ?', (now-RETENTION_DAYS*86400,))
            totals = dict(db.execute('SELECT COUNT(*) AS views, COALESCE(SUM(seconds),0) AS seconds, COALESCE(SUM(entered),0) AS entered, COALESCE(SUM(clicks),0) AS clicks, COALESCE(SUM(plays),0) AS plays, COALESCE(SUM(shares),0) AS shares, COALESCE(SUM(CASE WHEN clicks>0 THEN 1 ELSE 0 END),0) AS clicked FROM visits WHERE started>=?',(cutoff,)).fetchone())
            totals['active'] = db.execute('SELECT COUNT(*) FROM visits WHERE last_seen>=?',(now-45,)).fetchone()[0]
            series = {r['day']:dict(r) for r in db.execute("SELECT date(started,'unixepoch') AS day,COUNT(*) AS views,SUM(clicks) AS clicks FROM visits WHERE started>=? GROUP BY day",(cutoff,))}
            groups = {k:[dict(r) for r in db.execute(f'SELECT {k} AS name,COUNT(*) AS count FROM visits WHERE started>=? GROUP BY {k} ORDER BY count DESC,name LIMIT 12',(cutoff,))] for k in ('browser','os','device','source')}
            links = [dict(r) for r in db.execute('SELECT label,domain,SUM(count) AS count FROM clicks JOIN visits ON visits.id=clicks.visit WHERE visits.started>=? GROUP BY label,domain ORDER BY count DESC LIMIT 50',(cutoff,))]
        return {'totals':totals,'daily':[series.get((first+timedelta(days=i)).date().isoformat(),{'day':(first+timedelta(days=i)).date().isoformat(),'views':0,'clicks':0}) for i in range(days)],'groups':groups,'links':links,'days':days}

    def clear(self):
        with self.db() as db:
            db.execute('DELETE FROM visits')
