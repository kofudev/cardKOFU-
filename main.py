from pathlib import Path
from analytics import Analytics, source_domain
from urllib.parse import urlparse, urlencode
from urllib.request import Request, urlopen
from html.parser import HTMLParser
from mutagen import File as AudioFile
from mutagen.flac import Picture
import base64
import json
import os
import re
import secrets
import threading
import time
import shutil
from functools import wraps
from flask import Flask, send_from_directory, request, jsonify, session, abort
from werkzeug.security import generate_password_hash, check_password_hash

BASE = Path(__file__).resolve().parent
DATA = BASE / 'data'
DATA.mkdir(exist_ok=True)
UPLOADS = DATA / 'uploads'
UPLOADS.mkdir(exist_ok=True)
app = Flask(__name__, static_folder=None)
MAX_FILE_SIZE = 100 * 1024 * 1024
PARTS = DATA / 'pending'
PARTS.mkdir(exist_ok=True)
app.config.update(MAX_CONTENT_LENGTH=MAX_FILE_SIZE + 1024 * 1024, SESSION_COOKIE_HTTPONLY=True, SESSION_COOKIE_SAMESITE='Strict', SESSION_COOKIE_SECURE=os.getenv('COOKIE_SECURE') == '1')
lock = threading.Lock()
stats = Analytics(DATA / "analytics.sqlite3")


def secret_file(name, value):
    path = DATA / name
    if not path.exists():
        with path.open('x') as f:
            f.write(value)
        path.chmod(0o600)
    return path.read_text().strip()


app.secret_key = secret_file('session.key', secrets.token_hex(32))
password_hash = os.getenv('EDIT_PASSWORD')
if password_hash:
    password_hash = generate_password_hash(password_hash)
else:
    password_path = DATA / 'password.hash'
    if not password_path.exists():
        password = secrets.token_urlsafe(20)
        secret_file('password.hash', generate_password_hash(password))
        print(f'Premier démarrage — mot de passe /edit : {password}', flush=True)
    password_hash = password_path.read_text().strip()

BUNDLED_TRACKS = [{'title': 'Million', 'artist': 'Zamdane', 'audio': '/assets/million.mp3', 'cover': '/assets/million-cover.jpg', 'start': 0, 'spotify': '', 'titleFromFilename': False}, {'title': "T'ES BELLE", 'artist': 'Kayson', 'audio': '/assets/tes-belle.mp3', 'cover': '/assets/tes-belle-cover.jpg', 'start': 0, 'spotify': '', 'titleFromFilename': False}, {'title': 'Willy Wonka', 'artist': 'Sokra', 'audio': '/assets/willy-wonka.mp3', 'cover': '/assets/willy-wonka-cover.jpg', 'start': 0, 'spotify': '', 'titleFromFilename': False}]

DEFAULT = dict(name='Kofu', handle='@kofudev', role='Développeur indépendant', bio="Je développe depuis 5 ans, par passion et par curiosité.\nJ’aime comprendre comment les choses fonctionnent et créer mes propres projets. Cofondateur de Varelia.", footer='toujours en train de créer.', avatar='/assets/kofu.png', background='/assets/background.mp4', backgroundType='video', accent='#d5e9ff', textColor='#f5f8ff', opacity=50, blur=19, backgroundBlur=2, radius=25, volume=50, glow=True, tilt=False, gate=True, gateText='clique pour entrer...', shuffle=False, showPlaylist=True, analytics=True, links=[dict(label='GitHub', url='https://github.com/kofudev', icon='github'), dict(label='Varelia', url='https://varelia.fr', icon='globe', image='/assets/varelia.webp')], tracks=[dict(title='Été avec toi', artist='Adèle Castillon', audio='/assets/music.mp3', cover='', start=14), *BUNDLED_TRACKS])


def config():
    path = DATA / 'profile.json'
    data = {**DEFAULT, **json.loads(path.read_text(encoding='utf-8'))} if path.exists() else DEFAULT.copy()
    data['tracks'] = [{**track, 'spotify': spotify_link(track.get('spotify'))} for track in data['tracks'] if track.get('audio')]
    data['links'] = [{**item, 'image': safe_url(item.get('image', default_link_image(item.get('url'))), True)} for item in data['links']]
    return data


def default_link_image(url):
    try:
        return '/assets/varelia.webp' if urlparse(url or '').hostname in ('varelia.fr', 'www.varelia.fr') else ''
    except ValueError:
        return ''


def safe_url(value, media=False):
    if not isinstance(value, str) or len(value) > 2000:
        return ''
    if media and re.fullmatch(r'/(?:assets|media)/[a-zA-Z0-9_.-]+', value) and '..' not in value:
        return value
    try:
        u = urlparse(value)
        if u.scheme == 'https' and u.hostname and not u.username and not u.password:
            return value
    except ValueError:
        pass
    return ''


def spotify_link(value):
    if not isinstance(value, str) or len(value) > 2000:
        return ''
    match = re.fullmatch(r'https://open\.spotify\.com/(?:intl-[a-zA-Z-]+/)?track/([a-zA-Z0-9]{22})/?(?:[?#].*)?', value.strip())
    return 'https://open.spotify.com/track/' + match[1] if match else ''


class SpotifyPage(HTMLParser):
    def __init__(self):
        super().__init__()
        self.meta = {}

    def handle_starttag(self, tag, attrs):
        if tag == 'meta':
            a = dict(attrs)
            key = a.get('property') or a.get('name')
            if key and a.get('content'):
                self.meta[key] = a['content']


def spotify_fetch(url, data=None, headers=None):
    req = Request(url, data=data, headers={'User-Agent': 'cardKOFU/6.0', **(headers or {})})
    with urlopen(req, timeout=5) as res:
        return res.read(2 * 1024 * 1024).decode('utf-8', errors='replace')


def spotify_metadata(link):
    info = {'title': '', 'artist': '', 'cover': '', 'spotify': link}
    client = os.getenv('SPOTIFY_CLIENT_ID')
    secret = os.getenv('SPOTIFY_CLIENT_SECRET')
    if client and secret:
        try:
            auth = base64.b64encode(f'{client}:{secret}'.encode()).decode()
            token = json.loads(spotify_fetch('https://accounts.spotify.com/api/token', b'grant_type=client_credentials', {'Authorization': 'Basic ' + auth, 'Content-Type': 'application/x-www-form-urlencoded'}))['access_token']
            track = json.loads(spotify_fetch('https://api.spotify.com/v1/tracks/' + link.rsplit('/', 1)[-1] + '?market=FR', headers={'Authorization': 'Bearer ' + token}))
            info.update(title=track.get('name', ''), artist=', '.join(a['name'] for a in track.get('artists', []) if a.get('name')), cover=next((i['url'] for i in track.get('album', {}).get('images', []) if i.get('url')), ''))
        except Exception:
            pass
    if not all(info.values()):
        try:
            embed = json.loads(spotify_fetch('https://open.spotify.com/oembed?' + urlencode({'url': link})))
            info['title'] = info['title'] or embed.get('title', '')
            info['artist'] = info['artist'] or embed.get('author_name', '')
            info['cover'] = info['cover'] or embed.get('thumbnail_url', '')
        except Exception:
            pass
    if not all(info.values()):
        try:
            page = SpotifyPage()
            page.feed(spotify_fetch(link))
            meta = page.meta
            info['title'] = info['title'] or meta.get('og:title', '')
            info['artist'] = info['artist'] or meta.get('music:musician:name', '') or meta.get('twitter:audio:artist_name', '')
            if not info['artist']:
                description = meta.get('og:description', '')
                match = re.fullmatch(r'(.+?)\s*[·•]\s*(?:Song|Single|Track|Chanson|Titre)\s*[·•]\s*\d{4}', description, flags=re.I)
                if match:
                    info['artist'] = match[1]
            info['cover'] = info['cover'] or meta.get('og:image', '')
        except Exception:
            pass
    for key in ('title', 'artist'):
        info[key] = str(info[key] or '').strip()[:150]
    info['cover'] = safe_url(info['cover'])
    return info


def normalize(raw):
    if not isinstance(raw, dict):
        raise ValueError('Profil invalide')
    out = DEFAULT.copy()
    for k, limit in dict(name=60, handle=80, role=100, bio=2000, footer=180, gateText=120).items():
        out[k] = str(raw.get(k, out[k]))[:limit]
    for k in ('avatar', 'background'):
        out[k] = safe_url(raw.get(k, out[k]), True)
    out['backgroundType'] = 'image' if raw.get('backgroundType') == 'image' else 'video'
    for k in ('accent', 'textColor'):
        v = raw.get(k, out[k])
        if isinstance(v, str) and re.fullmatch(r'#[0-9a-fA-F]{6}', v): out[k] = v
    for k, top in dict(opacity=100, blur=40, backgroundBlur=30, radius=45, volume=100).items():
        out[k] = max(0, min(top, int(raw.get(k, out[k]))))
    for k in ('glow', 'tilt', 'gate', 'shuffle', 'showPlaylist', 'analytics'):
        out[k] = bool(raw.get(k, out[k]))
    out['links'] = []
    for item in raw.get('links', [])[:50]:
        url = safe_url(item.get('url'))
        if not url: raise ValueError('URL invalide')
        if url: out['links'].append(dict(label=str(item.get('label', 'Lien'))[:60], url=url, icon=item.get('icon') if item.get('icon') in ('github', 'globe', 'discord', 'instagram', 'tiktok', 'youtube', 'spotify', 'link') else 'link', image=safe_url(item.get('image', default_link_image(url)), True)))
    out['tracks'] = []
    for item in raw.get('tracks', [])[:100]:
        audio = safe_url(item.get('audio'), True)
        if not audio: raise ValueError('Fichier audio invalide')
        out['tracks'].append(dict(title=str(item.get('title') or 'Sans titre')[:150], artist=str(item.get('artist', ''))[:150], audio=audio, cover=safe_url(item.get('cover'), True), start=max(0, min(3600, int(item.get('start', 0)))), spotify=spotify_link(item.get('spotify')), titleFromFilename=bool(item.get('titleFromFilename', False))))
    return out


def protected(fn):
    @wraps(fn)
    def wrapped(*args, **kwargs):
        if not session.get('admin'): abort(401)
        if request.method != 'GET' and not secrets.compare_digest(request.headers.get('X-CSRF-Token', ''), session.get('csrf', '-')): abort(403)
        return fn(*args, **kwargs)
    return wrapped


@app.after_request
def headers(response):
    response.headers['X-Content-Type-Options'] = 'nosniff'
    response.headers['Referrer-Policy'] = 'strict-origin-when-cross-origin'
    response.headers['Content-Security-Policy'] = "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' https: data:; media-src 'self' https:; frame-src 'none'; frame-ancestors 'self'; object-src 'none'; base-uri 'none'; form-action 'self'"
    if request.path.startswith(('/api/', '/edit')) or request.path in ('/', '/script.js', '/style.css', '/analytics-client.js', '/analytics-admin.js', '/analytics.css'):
        response.headers['Cache-Control'] = 'no-store'
    response.headers['X-Card-Version'] = '9'
    return response


@app.get('/')
def index(): return send_from_directory(BASE, 'index.html')


@app.get('/edit')
def edit(): return send_from_directory(BASE, 'edit.html')


@app.get('/<any(style.css,script.js,edit.css,edit.js,analytics-client.js,analytics-admin.js,analytics.css):filename>')
def static_file(filename): return send_from_directory(BASE, filename)


@app.get('/favicon.ico')
def favicon(): return send_from_directory(BASE / 'assets', 'favicon.ico', mimetype='image/x-icon')


@app.get('/assets/<path:filename>')
def assets(filename): return send_from_directory(BASE / 'assets', filename)


@app.get('/media/<filename>')
def media(filename): return send_from_directory(UPLOADS, filename)


@app.get('/api/profile')
def get_profile(): return jsonify(config())


@app.get('/api/bundled-tracks')
@protected
def bundled_tracks(): return jsonify(BUNDLED_TRACKS)


@app.get('/api/session')
def get_session(): return jsonify(admin=bool(session.get('admin')), csrf=session.get('csrf', ''))


from time import monotonic
attempts = {}


@app.post('/api/login')
def login():
    ip = request.remote_addr or 'unknown'
    now = monotonic()
    with lock:
        for key in list(attempts):
            if now - attempts[key][0] > 300: del attempts[key]
        since, count = attempts.get(ip, (now, 0))
        if count >= 8: return jsonify(error='Trop de tentatives. Réessaie dans cinq minutes.'), 429
        attempts[ip] = (since, count + 1)
    raw = request.get_json(silent=True) or {}
    if not isinstance(raw, dict): return jsonify(error='Requête invalide.'), 400
    password = raw.get('password', '')
    if not isinstance(password, str) or len(password) > 500 or not check_password_hash(password_hash, password): return jsonify(error='Mot de passe incorrect.'), 401
    session.clear()
    session['admin'] = True
    session['csrf'] = secrets.token_hex(32)
    with lock: attempts.pop(ip, None)
    return jsonify(admin=True, csrf=session['csrf'])


@app.post('/api/logout')
@protected
def logout():
    session.clear()
    return jsonify(ok=True)


@app.put('/api/profile')
@protected
def save_profile():
    try: data = normalize(request.get_json())
    except (ValueError, TypeError, AttributeError, OverflowError): return jsonify(error='Données invalides.'), 400
    with lock:
        tmp = DATA / 'profile.tmp'
        tmp.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding='utf-8')
        tmp.replace(DATA / 'profile.json')
    return jsonify(data)


@app.post('/api/spotify-metadata')
@protected
def lookup_spotify():
    raw = request.get_json(silent=True) or {}
    link = spotify_link(raw.get('url')) if isinstance(raw, dict) else ''
    if not link:
        return jsonify(error='Colle un lien Spotify vers un titre, pas un album ou une playlist.'), 400
    info = spotify_metadata(link)
    if not any(info[k] for k in ('title', 'artist', 'cover')):
        return jsonify(error='Spotify ne fournit pas les informations de ce titre pour le moment.'), 502
    return jsonify(info)


@app.errorhandler(413)
def too_large(error):
    return jsonify(error='Requête trop volumineuse. Limite par fichier : 100 Mio.'), 413


def finish_upload(path, filename):
    ext = Path(filename).suffix.lower()
    with path.open('rb') as stream:
        sig = stream.read(16)
    valid = {'.png': sig.startswith(b'\x89PNG\r\n\x1a\n'), '.jpg': sig.startswith(b'\xff\xd8\xff'), '.jpeg': sig.startswith(b'\xff\xd8\xff'), '.webp': sig[:4] == b'RIFF' and sig[8:12] == b'WEBP', '.gif': sig[:6] in (b'GIF87a', b'GIF89a'), '.mp3': sig.startswith(b'ID3') or len(sig)>1 and sig[0]==255 and sig[1]&224==224, '.mp4': sig[4:8] == b'ftyp', '.m4a': sig[4:8] == b'ftyp', '.wav': sig[:4]==b'RIFF' and sig[8:12]==b'WAVE', '.ogg': sig.startswith(b'OggS'), '.flac': sig.startswith(b'fLaC'), '.webm': sig.startswith(b'\x1a\x45\xdf\xa3')}
    if not valid.get(ext):
        path.unlink(missing_ok=True)
        return jsonify(error='Format non reconnu ou non autorisé.'), 400
    name = secrets.token_hex(16) + ext
    path.replace(UPLOADS / name)
    result = {'url': '/media/' + name}
    if ext in ('.mp3', '.wav', '.ogg', '.m4a', '.flac', '.webm'):
        result.update(audio_metadata(UPLOADS / name, Path(filename).stem))
    return jsonify(result)


@app.post('/api/upload')
@protected
def upload():
    f = request.files.get('file')
    if not f: return jsonify(error='Fichier manquant.'), 400
    path = PARTS / (secrets.token_hex(16) + '.direct')
    try:
        f.save(path)
        if path.stat().st_size > MAX_FILE_SIZE:
            return too_large(None)
        return finish_upload(path, f.filename or '')
    finally:
        path.unlink(missing_ok=True)


@app.post('/api/upload/start')
@protected
def start_upload():
    raw = request.get_json(silent=True)
    if not isinstance(raw, dict): return jsonify(error='Requête invalide.'), 400
    filename, size = raw.get('name'), raw.get('size')
    if not isinstance(filename, str) or not filename or len(filename) > 255 or type(size) is not int or size <= 0:
        return jsonify(error='Fichier invalide.'), 400
    if size > MAX_FILE_SIZE: return too_large(None)
    if Path(filename).suffix.lower() not in ('.png', '.jpg', '.jpeg', '.webp', '.gif', '.mp3', '.mp4', '.m4a', '.wav', '.ogg', '.flac', '.webm'):
        return jsonify(error='Format non autorisé.'), 400
    with lock:
        for folder in PARTS.iterdir():
            if folder.is_dir() and time.time() - folder.stat().st_mtime > 86400:
                shutil.rmtree(folder, ignore_errors=True)
        if sum(folder.is_dir() for folder in PARTS.iterdir()) >= 20:
            return jsonify(error='Trop de transferts en cours.'), 429
        token = secrets.token_hex(16)
        folder = PARTS / token
        folder.mkdir()
        (folder / 'meta.json').write_text(json.dumps({'name': filename, 'size': size, 'owner': session['csrf']}), encoding='utf-8')
        (folder / 'file').touch()
    return jsonify(id=token, chunkSize=256 * 1024, version=9)


def pending_upload(token):
    if not re.fullmatch(r'[a-f0-9]{32}', token): abort(404)
    folder = PARTS / token
    try:
        meta = json.loads((folder / 'meta.json').read_text(encoding='utf-8'))
    except (OSError, ValueError):
        abort(404)
    if not secrets.compare_digest(meta['owner'], session['csrf']): abort(404)
    return folder, meta


@app.post('/api/upload/<token>/chunk')
@protected
def upload_chunk(token):
    if request.content_length is None or not 0 < request.content_length <= 1024 * 1024:
        return too_large(None)
    try: offset = int(request.headers.get('X-Upload-Offset', '-1'))
    except ValueError: return jsonify(error='Position invalide.'), 400
    data = request.get_data(cache=False)
    if len(data) != request.content_length: return jsonify(error='Bloc incomplet.'), 400
    with lock:
        folder, meta = pending_upload(token)
        path = folder / 'file'
        current = path.stat().st_size
        if current != offset or current + len(data) > meta['size']:
            return jsonify(error='Position de transfert invalide.', offset=current), 409
        with path.open('ab') as stream: stream.write(data)
        os.utime(folder, None)
    return jsonify(offset=current + len(data))


@app.post('/api/upload/<token>/finish')
@protected
def complete_upload(token):
    with lock:
        folder, meta = pending_upload(token)
        path = folder / 'file'
        if path.stat().st_size != meta['size']:
            return jsonify(error='Transfert incomplet.'), 409
        try: return finish_upload(path, meta['name'])
        finally: shutil.rmtree(folder, ignore_errors=True)


@app.delete('/api/upload/<token>')
@protected
def cancel_upload(token):
    with lock:
        folder, _ = pending_upload(token)
        shutil.rmtree(folder, ignore_errors=True)
    return jsonify(ok=True)


def audio_metadata(path, filename):
    info = dict(title=filename[:150] or 'Sans titre', artist='', cover='', titleFromFilename=True)
    try:
        audio = AudioFile(path)
        if audio is None:
            return info
        tags = audio.tags or {}
        for field, keys in (('title', ('TIT2', 'title', '\xa9nam')), ('artist', ('TPE1', 'artist', '\xa9ART'))):
            for key in keys:
                value = tags.get(key)
                if value:
                    info[field] = str(value[0] if isinstance(value, list) else value)[:150]
                    if field == 'title': info['titleFromFilename'] = False
                    break
        picture = next(iter(getattr(audio, 'pictures', [])), None)
        if picture is None and hasattr(tags, 'getall'):
            pictures = tags.getall('APIC')
            picture = next((p for p in pictures if p.type == 3), next(iter(pictures), None))
        if picture is None and tags.get('metadata_block_picture'):
            picture = Picture(base64.b64decode(tags['metadata_block_picture'][0]))
        raw = picture.data if picture is not None else None
        if raw is None and tags.get('covr'):
            raw = bytes(tags['covr'][0])
        if raw and len(raw) <= 8 * 1024 * 1024:
            ext = '.jpg' if raw.startswith(b'\xff\xd8\xff') else '.png' if raw.startswith(b'\x89PNG\r\n\x1a\n') else '.webp' if raw[:4] == b'RIFF' and raw[8:12] == b'WEBP' else ''
            if ext:
                name = secrets.token_hex(16) + ext
                (UPLOADS / name).write_bytes(raw)
                info['cover'] = '/media/' + name
    except Exception:
        pass
    return info



def tracking_allowed():
    return (not session.get('admin') and request.headers.get('DNT') != '1'
            and request.headers.get('Sec-GPC') != '1'
            and request.headers.get('Sec-Fetch-Site', 'same-origin') in ('same-origin', 'none')
            and config().get('analytics', True))


def tracking_payload():
    if request.content_length is None or request.content_length > 4096:
        abort(400)
    raw = request.get_json(silent=True)
    if not isinstance(raw, dict):
        abort(400)
    return raw


@app.post('/api/analytics/start')
def analytics_start():
    if not tracking_allowed():
        return jsonify(id=None)
    raw = tracking_payload()
    source = raw.get('source', '')
    token = stats.start(request.headers.get('User-Agent', '')[:1024], source if isinstance(source,str) else '')
    return jsonify(id=token)


@app.post('/api/analytics/event')
def analytics_event():
    if not tracking_allowed():
        return '', 204
    raw = tracking_payload()
    kind = raw.get('kind')
    if not isinstance(kind,str):
        abort(400)
    link = None
    if kind == 'click':
        index = raw.get('link')
        links = config()['links']
        if type(index) is not int or not 0 <= index < len(links):
            abort(400)
        item = links[index]
        link = (item['label'],source_domain(item['url']))
    if not stats.event(raw.get('id'),kind,raw.get('seconds'),link):
        return '', 400
    return '', 204


@app.get('/api/analytics')
@protected
def analytics_summary():
    days = request.args.get('days', 7, type=int)
    if days not in (1,7,30,90):
        return jsonify(error='Période invalide.'), 400
    return jsonify(stats.summary(days))


@app.delete('/api/analytics')
@protected
def analytics_clear():
    stats.clear()
    return jsonify(ok=True)


if __name__ == '__main__':
    app.run(host='0.0.0.0', port=int(os.getenv('SERVER_PORT', '57000')), debug=False)
