(() => {
    if (navigator.globalPrivacyControl || navigator.doNotTrack === '1' || window.doNotTrack === '1') return;
    let id, total = 0, since = document.hidden ? null : performance.now(), pending = [], disabled = false;
    const seconds = () => Math.floor((total + (since === null ? 0 : performance.now()-since))/1000);
    function send(kind, link) {
        if (disabled) return;
        const data = {kind, seconds:seconds(), link};
        if (!id) { if (pending.length < 40) pending.push(data); return; }
        transmit(data);
    }
    function transmit(data) {
        const body = JSON.stringify({...data,id});
        if (navigator.sendBeacon && navigator.sendBeacon('/api/analytics/event',new Blob([body],{type:'application/json'}))) return;
        fetch('/api/analytics/event',{method:'POST',headers:{'Content-Type':'application/json'},body,keepalive:true}).catch(()=>{});
    }
    let source = '';
    try { source = new URL(document.referrer).origin; } catch {}
    fetch('/api/analytics/start',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({source}),cache:'no-store'}).then(r=>r.ok?r.json():{}).then(data=>{
        id=data.id;
        if (!id) { disabled=true; pending=[]; return; }
        pending.forEach(transmit); pending=[];
        if (!document.hidden) send('heartbeat');
    }).catch(()=>{disabled=true;pending=[];});
    window.cardAnalytics = send;
    document.addEventListener('visibilitychange',()=>{
        if(document.hidden){if(since!==null)total+=performance.now()-since;since=null;send('hidden');}
        else if(since===null){since=performance.now();send('heartbeat');}
    });
    window.addEventListener('pagehide',()=>{if(since!==null)total+=performance.now()-since;since=null;send('hidden');});
    window.addEventListener('pageshow',()=>{if(!document.hidden&&since===null){since=performance.now();send('heartbeat');}});
    setInterval(()=>{if(!document.hidden)send('heartbeat');},15000);
    document.addEventListener('click',e=>{
        const link=e.target.closest('a[data-analytics-link]');
        if(link)send('click',Number(link.dataset.analyticsLink));
    },true);
    document.addEventListener('auxclick',e=>{const link=e.target.closest('a[data-analytics-link]');if(e.button===1&&link)send('click',Number(link.dataset.analyticsLink));},true);
})();
