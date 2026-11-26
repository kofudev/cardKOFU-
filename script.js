const music = document.getElementById('music');
const enter = document.getElementById('enter');
const page = document.getElementById('page');
const volumeControl = document.getElementById('volume-control');
const player = document.querySelector('.music-player');
const playBtn = document.getElementById('play-btn');
const muteBtn = document.getElementById('mute-btn');
const volume = document.getElementById('volume');
const progress = document.getElementById('progress');
const currentTime = document.getElementById('current-time');
const duration = document.getElementById('duration');
const status = document.getElementById('music-status');
const share = document.getElementById('share');
const toast = document.getElementById('toast');
const background = document.querySelector('.background');
const startAt = 14;
let lastVolume = 0.5;
let toastTimer;
let entered = false;

music.volume = lastVolume;
enter.hidden = false;
page.classList.add('waiting');
page.inert = true;
volumeControl.inert = true;

function setIcon(button, name) {
    button.querySelector('use').setAttribute('href', '#' + name);
}

function formatTime(seconds) {
    const time = Math.max(0, Math.floor(seconds || 0));
    return Math.floor(time / 60) + ':' + String(time % 60).padStart(2, '0');
}

function fillRange(input) {
    const min = Number(input.min);
    const max = Number(input.max);
    const percent = max > min ? (Number(input.value) - min) / (max - min) * 100 : 0;
    input.style.setProperty('--fill', percent + '%');
}

function startPosition() {
    return Number.isFinite(music.duration) && music.duration <= startAt ? 0 : startAt;
}

function resetMusic() {
    music.currentTime = startPosition();
}

function updateProgress() {
    if (!Number.isFinite(music.duration)) return;
    const offset = startPosition();
    const length = Math.max(0, music.duration - offset);
    const elapsed = Math.max(0, music.currentTime - offset);
    progress.max = length || 1;
    progress.value = Math.min(elapsed, length);
    progress.disabled = length === 0;
    currentTime.textContent = formatTime(elapsed);
    duration.textContent = formatTime(length);
    fillRange(progress);
}

function updatePlayer() {
    const playing = !music.paused && !music.ended;
    player.classList.toggle('playing', playing);
    setIcon(playBtn, playing ? 'pause' : 'play');
    playBtn.setAttribute('aria-label', playing ? 'Mettre en pause' : 'Lire la musique');
    status.textContent = playing ? 'En lecture' : 'En pause';
}

function updateVolume() {
    const silent = music.muted || music.volume === 0;
    volume.value = silent ? 0 : music.volume;
    setIcon(muteBtn, silent ? 'muted' : 'sound');
    muteBtn.setAttribute('aria-label', silent ? 'Activer le son' : 'Couper le son');
    muteBtn.setAttribute('aria-pressed', String(silent));
    fillRange(volume);
}

function notify(message) {
    toast.textContent = message;
    toast.classList.add('visible');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toast.classList.remove('visible'), 2600);
}

async function playMusic() {
    try {
        if (music.ended || music.currentTime < startPosition()) resetMusic();
        await music.play();
    } catch {
        status.textContent = 'Lecture indisponible';
        notify('Impossible de lancer la musique. Réessaie avec le bouton lecture.');
    }
}

enter.addEventListener('click', () => {
    if (entered) return;
    entered = true;
    playMusic();
    enter.classList.add('leaving');
    page.classList.remove('waiting');
    page.inert = false;
    volumeControl.inert = false;
    playBtn.focus({ preventScroll: true });
    setTimeout(() => { enter.hidden = true; }, 650);
});

playBtn.addEventListener('click', () => {
    if (music.paused || music.ended) playMusic();
    else music.pause();
});

muteBtn.addEventListener('click', () => {
    if (music.muted || music.volume === 0) {
        if (music.volume === 0) music.volume = lastVolume;
        music.muted = false;
    } else {
        lastVolume = music.volume;
        music.muted = true;
    }
    updateVolume();
});

volume.addEventListener('input', () => {
    const value = Number(volume.value);
    music.volume = value;
    music.muted = false;
    if (value > 0) lastVolume = value;
    updateVolume();
});

progress.addEventListener('input', () => {
    if (!Number.isFinite(music.duration)) return;
    music.currentTime = Math.min(startPosition() + Number(progress.value), music.duration);
    updateProgress();
});

music.addEventListener('loadedmetadata', () => {
    if (music.currentTime < startPosition()) resetMusic();
    updateProgress();
});
music.addEventListener('timeupdate', updateProgress);
music.addEventListener('durationchange', updateProgress);
music.addEventListener('play', updatePlayer);
music.addEventListener('pause', updatePlayer);
music.addEventListener('volumechange', updateVolume);
music.addEventListener('ended', () => {
    resetMusic();
    if (entered) playMusic();
});
music.addEventListener('error', () => {
    updatePlayer();
    status.textContent = 'Audio indisponible';
});

share.addEventListener('click', async () => {
    if (location.protocol === 'file:') {
        notify('Mets le site en ligne pour partager son lien.');
        return;
    }
    try {
        await navigator.clipboard.writeText(location.href);
        setIcon(share, 'check');
        notify('Lien copié !');
        setTimeout(() => setIcon(share, 'link'), 1800);
    } catch {
        notify('Copie le lien depuis la barre d’adresse.');
    }
});

if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    background.pause();
    background.removeAttribute('autoplay');
}

if (music.readyState >= 1) {
    resetMusic();
    updateProgress();
}
updatePlayer();
updateVolume();
