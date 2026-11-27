const $ = id => document.getElementById(id);
const music = $('music'), page = $('page'), enter = $('enter'), player = document.querySelector('.music-player');
const progress = $('progress'), volume = $('volume'), status = $('music-status'), cover = $('cover');
const video = document.querySelector('video.background'), image = document.querySelector('.background-image');
let profile, tracks = [], index = 0, entered = false, lastVolume = .5, toastTimer, offset = 0, playbackId = 0;
const failedTracks = new Set();
const icons = {discord:'◈', instagram:'◎', tiktok:'♪', youtube:'▶', spotify:'≋'};
function setIcon(button, name) { button.querySelector('use').setAttribute('href', '#' + name); }
function formatTime(n) { n = Math.max(0, Math.floor(n || 0)); return Math.floor(n / 60) + ':' + String(n % 60).padStart(2, '0'); }
function fillRange(el) { el.style.setProperty('--fill', (Number(el.value) / Number(el.max || 1) * 100) + '%'); }
function notify(text) { $('toast').textContent = text; $('toast').classList.add('visible'); clearTimeout(toastTimer); toastTimer = setTimeout(() => $('toast').classList.remove('visible'), 2600); }
function startPosition() { return Number.isFinite(music.duration) && music.duration <= offset ? 0 : offset; }
function updateProgress() {
    if (!Number.isFinite(music.duration)) return;
    const length = Math.max(0, music.duration - startPosition()), elapsed = Math.max(0, music.currentTime - startPosition());
    progress.max = length || 1; progress.value = Math.min(elapsed, length); progress.disabled = !length;
    $('current-time').textContent = formatTime(elapsed); $('duration').textContent = formatTime(length); fillRange(progress);
}
function updatePlayer() {
    const playing = !music.paused && !music.ended;
    player.classList.toggle('playing', playing); setIcon($('play-btn'), playing ? 'pause' : 'play');
    $('play-btn').setAttribute('aria-label', playing ? 'Mettre en pause' : 'Lire la musique');
    if (tracks[index]?.audio) status.textContent = playing ? 'En lecture' : 'En pause';
}
function updateVolume() { const silent = music.muted || music.volume === 0; volume.value = silent ? 0 : music.volume; setIcon($('mute-btn'), silent ? 'muted' : 'sound'); $('mute-btn').setAttribute('aria-pressed', String(silent)); fillRange(volume); }
async function playMusic() {
    if (!tracks[index]?.audio) return;
    const id = playbackId;
    try {
        if (music.readyState && (music.ended || music.currentTime < startPosition())) music.currentTime = startPosition();
        await music.play();
    } catch (e) {
        if (id !== playbackId || e.name === 'AbortError') return;
        if (e.name === 'NotAllowedError') {
            status.textContent = 'Clique sur lecture';
            $('play-btn').focus({preventScroll:true});
        } else if (music.error || e.name === 'NotSupportedError') {
            handleAudioError();
        } else {
            status.textContent = 'Lecture indisponible';
        }
    }
}
function availableTracks() {
    return tracks.map((t, i) => t.audio && !failedTracks.has(i) ? i : -1).filter(i => i !== -1);
}
function handleAudioError() {
    if (!tracks[index]?.audio || failedTracks.has(index)) return;
    failedTracks.add(index);
    status.textContent = 'Audio indisponible';
    if (entered && availableTracks().length) nextTrack(1, true);
}
function drawQueue() {
    $('queue').replaceChildren();
    tracks.forEach((t, i) => {
        const b = document.createElement('button'); b.type = 'button'; b.classList.toggle('active', i === index);
        const pic = document.createElement(t.cover ? 'img' : 'span'); if (t.cover) { pic.src = t.cover; pic.alt = ''; } else { pic.className = 'cover-placeholder'; pic.textContent = '♪'; }
        const text = document.createElement('span'), title = document.createElement('strong'), sub = document.createElement('small'); title.textContent = t.title; sub.textContent = t.artist || 'Audio complet'; text.append(title, sub); b.append(pic,text); b.onclick = () => selectTrack(i, true); $('queue').append(b);
    });
}
function selectTrack(i, play = false) {
    if (!tracks.length) return;
    playbackId++; music.pause(); index = (i + tracks.length) % tracks.length; const t = tracks[index]; offset = t.start || 0;
    document.querySelector('.music-info strong').textContent = t.title; document.querySelector('.music-info small').textContent = t.artist || '';
    const source = $('spotify-source'); source.hidden = !t.spotify; if (t.spotify) source.href = t.spotify; else source.removeAttribute('href');
    cover.hidden = !t.cover; if (t.cover) cover.src = t.cover; else cover.removeAttribute('src');
    progress.disabled = true; progress.value = 0; fillRange(progress); $('duration').textContent = $('current-time').textContent = '0:00';
    music.src = t.audio; music.load(); status.textContent = 'En pause'; if (play) playMusic();
    drawQueue();
}
function nextTrack(direction = 1, automatic = false) {
    if (!tracks.length) return;
    const playable = availableTracks();
    const choices = playable;
    if (!choices.length) return;
    if (profile.shuffle && direction === 1) {
        const others = choices.filter(i => i !== index);
        selectTrack(others.length ? others[Math.floor(Math.random() * others.length)] : choices[0], true);
        return;
    }
    for (let step = 1; step <= tracks.length; step++) {
        const next = (index + direction * step + tracks.length) % tracks.length;
        if (choices.includes(next)) { selectTrack(next, true); return; }
    }
}
function startProfileMusic() {
    const playable = availableTracks();
    if (playable.length) {
        if (!playable.includes(index)) selectTrack(playable[0], true);
        else playMusic();
    }
}
function render(p) {
    profile = p; tracks = (p.tracks || []).filter(t => t.audio);
    document.title = p.name + ' — Profil'; document.querySelector('h1').textContent = p.name;
    document.querySelector('.avatar').src = p.avatar || '/assets/kofu.png'; document.querySelector('.avatar').alt = 'Photo de ' + p.name;
    document.querySelector('.handle').textContent = [p.handle,p.role].filter(Boolean).join(' · ');
    const bio = document.createElement('p'); bio.textContent = p.bio; document.querySelector('.bio').replaceChildren(bio);
    document.querySelector('.card-footer span').textContent = p.footer;
    document.querySelector('.enter-text').textContent = p.gateText;
    const root = document.documentElement.style; root.setProperty('--accent',p.accent); root.setProperty('color',p.textColor); root.setProperty('--card-opacity',p.opacity/100); root.setProperty('--card-blur',p.blur+'px'); root.setProperty('--card-radius',p.radius+'px'); root.setProperty('--bg-blur',p.backgroundBlur+'px');
    document.body.classList.toggle('no-glow', !p.glow);
    video.pause(); video.replaceChildren(); video.removeAttribute('poster'); video.hidden = p.backgroundType !== 'video' || !p.background; image.hidden = p.backgroundType !== 'image' || !p.background;
    if (!video.hidden) { video.src = p.background; if (!matchMedia('(prefers-reduced-motion: reduce)').matches) video.play().catch(()=>{}); } else if (!image.hidden) image.src = p.background;
    const socials = document.querySelector('.socials'), share = $('share'); socials.replaceChildren();
    p.links.forEach((l, linkIndex) => { const a = document.createElement('a'); a.className = 'social'; a.href = l.url; a.target = '_blank'; a.rel = 'noopener noreferrer'; a.dataset.tooltip = l.label; a.dataset.analyticsLink = linkIndex; a.setAttribute('aria-label',l.label); if (l.image) { const img = document.createElement('img'); img.src = l.image; img.alt = ''; img.className = 'custom-icon'; img.onerror = () => { img.remove(); a.textContent = '↗'; }; a.append(img); } else if (l.icon === 'github') { const img = document.createElement('img'); img.src = '/assets/github.svg'; img.alt = ''; a.append(img); } else if (icons[l.icon]) { a.textContent = icons[l.icon]; a.style.fontSize = '26px'; } else { const svg = document.createElementNS('http://www.w3.org/2000/svg','svg'), use = document.createElementNS('http://www.w3.org/2000/svg','use'); use.setAttribute('href','#'+(l.icon==='globe'?'globe':'link')); svg.append(use); a.append(svg); } socials.append(a); }); socials.append(share);
    lastVolume = p.volume / 100; music.volume = lastVolume; updateVolume();
    player.hidden = !tracks.length; $('queue-toggle').hidden = !p.showPlaylist; $('volume-control').hidden = !tracks.length;
    if (p.tilt && matchMedia('(pointer: fine)').matches && !matchMedia('(prefers-reduced-motion: reduce)').matches) { const card = document.querySelector('.card'); card.onpointermove = e => { const r = card.getBoundingClientRect(); card.style.transform = `perspective(900px) rotateX(${(0.5-(e.clientY-r.top)/r.height)*8}deg) rotateY(${((e.clientX-r.left)/r.width-.5)*8}deg)`; }; card.onpointerleave = () => card.style.transform = ''; }
    if (tracks.length) selectTrack(availableTracks()[0] ?? 0);
    if (p.gate) { enter.hidden = false; page.classList.add('waiting'); page.inert = true; $('volume-control').inert = true; }
    else { entered = true; window.cardAnalytics?.('enter'); startProfileMusic(); }
}
enter.onclick = () => { if (!entered) window.cardAnalytics?.('enter'); entered = true; page.classList.remove('waiting'); page.inert = false; $('volume-control').inert = false; enter.classList.add('leaving'); setTimeout(() => enter.hidden = true,650); startProfileMusic(); };
$('play-btn').onclick = () => music.paused ? playMusic() : music.pause();
$('prev').onclick = () => nextTrack(-1); $('next').onclick = () => nextTrack();
$('queue-toggle').onclick = () => { $('queue').hidden = !$('queue').hidden; $('queue-toggle').setAttribute('aria-expanded',String(!$('queue').hidden)); };
$('mute-btn').onclick = () => { if (music.muted || music.volume === 0) { music.muted = false; if (!music.volume) music.volume = lastVolume || .5; } else { lastVolume = music.volume; music.muted = true; } updateVolume(); };
volume.oninput = () => { music.muted = false; music.volume = Number(volume.value); if (music.volume) lastVolume = music.volume; updateVolume(); };
progress.oninput = () => { if (Number.isFinite(music.duration)) music.currentTime = Math.min(startPosition()+Number(progress.value),music.duration); };
music.onloadedmetadata = () => { music.currentTime = startPosition(); updateProgress(); }; music.ontimeupdate = updateProgress; music.ondurationchange = updateProgress; music.onplay = () => { updatePlayer(); window.cardAnalytics?.('play'); }; music.onpause = updatePlayer; music.onvolumechange = updateVolume; music.onended = () => nextTrack(1, true); music.onerror = handleAudioError;
$('share').onclick = async () => { try { await navigator.clipboard.writeText(location.origin + '/'); window.cardAnalytics?.('share'); notify('Lien copié !'); } catch { notify('Copie le lien depuis la barre d’adresse.'); } };
fetch('/api/profile').then(r => { if (!r.ok) throw Error(); return r.json(); }).then(render).catch(() => notify('Impossible de charger le profil.'));
