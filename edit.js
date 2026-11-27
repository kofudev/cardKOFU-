const $ = id => document.getElementById(id);
let draft, csrf = '', dirty = false, busy = 0, timer;
const tabs = {identity:['Profil','Une identité qui te ressemble.'], appearance:['Apparence','Fais de ton profil un espace unique.'], links:['Liens sociaux','Tous tes univers au même endroit.'], music:['Musique','Crée la bande-son de ton profil.'], analytics:['Analytics','Comprends comment ton profil est consulté.']};
function notice(text) { $('notice').textContent = text; clearTimeout(timer); timer = setTimeout(() => $('notice').textContent = '', 4500); }
async function api(path, method='GET', body) {
    const headers = {'X-CSRF-Token':csrf};
    if (body && !(body instanceof FormData) && !(body instanceof Blob)) { headers['Content-Type']='application/json'; body=JSON.stringify(body); }
    const res=await fetch('/api/'+path,{method,headers,body,cache:'no-store'});
    const data=await res.json().catch(()=>({}));
    if (!res.ok) { const e=new Error(data.error || (res.status===401?'Session expirée. Recharge la page.': 'Erreur '+res.status)); e.data=data; e.status=res.status; throw e; }
    return data;
}
function change() { dirty=true; $('save').textContent='Publier les modifications'; preview(); }
function preview() {
    if (!draft) return;
    $('preview-name').textContent=draft.name; $('preview-name').style.textShadow=draft.glow?'0 0 18px #ffffff80':'none'; $('preview-avatar').src=draft.avatar || '/assets/kofu.png';
    $('preview-handle').textContent=[draft.handle,draft.role].filter(Boolean).join(' · '); $('preview-bio').textContent=draft.bio; $('preview-footer').textContent=draft.footer;
    $('preview-links').replaceChildren(); draft.links.forEach(l=>{const s=document.createElement('span');if(l.image){const img=element('img');img.src=l.image;img.alt='';s.append(img);}else{s.textContent=l.label;}s.style.color=draft.accent;$('preview-links').append(s);});
    const bg = $('preview-bg'), card=$('preview-card'); const bgUrl=draft.backgroundType==='image'?draft.background:(draft.background==='/assets/background.mp4'?'/assets/poster.jpg':'');
    bg.style.backgroundImage=bgUrl?`url(${JSON.stringify(bgUrl)})`:''; card.style.background=`rgb(16 19 28 / ${draft.opacity/100})`; card.style.backdropFilter=`blur(${draft.blur}px)`;card.style.borderRadius=draft.radius+'px';card.style.color=draft.textColor;
    $('preview-music').hidden=!draft.tracks.length; $('preview-music').textContent=draft.tracks.length?'♫ '+(draft.tracks[0].title||'Sans titre')+' · '+draft.tracks.length+' titre(s)':'';
}
function bindFields() {
    document.querySelectorAll('[data-field]').forEach(el=>{const k=el.dataset.field; if(el.type==='checkbox')el.checked=draft[k];else el.value=draft[k]??'';const output=el.parentElement.querySelector('output');if(output)output.textContent=el.value;el.oninput=()=>{draft[k]=el.type==='checkbox'?el.checked:el.type==='range'?Number(el.value):el.value;if(output)output.textContent=el.value;change();};});
}
async function transferFile(file, onProgress=()=>{}) {
    if (!file.size || file.size>100*1024*1024) throw new Error('Fichier vide ou supérieur à 100 Mio.');
    const {id,chunkSize}=await api('upload/start','POST',{name:file.name,size:file.size});
    let offset=0, block=Math.min(chunkSize||256*1024,256*1024);
    try {
        while(offset<file.size){
            const part=file.slice(offset,offset+block);
            const response=await fetch(`/api/upload/${id}/chunk`,{method:'POST',headers:{'X-CSRF-Token':csrf,'X-Upload-Offset':String(offset),'Content-Type':'application/octet-stream'},body:part});
            if(response.status===413 && block>8*1024){block=Math.max(8*1024,Math.floor(block/2));continue;}
            const result=await response.json().catch(()=>({}));
            if(!response.ok)throw new Error(result.error||(response.status===413?'Le proxy refuse même les blocs de 8 Kio. Vérifie la limite du serveur.':'Erreur '+response.status));
            if(result.offset!==offset+part.size)throw new Error('Transfert incomplet. Réessaie.');
            offset=result.offset;onProgress(Math.round(offset/file.size*100));
        }
        return await api(`upload/${id}/finish`,'POST');
    } catch(e){await api(`upload/${id}`,'DELETE').catch(()=>{});throw e;}
}
async function upload(file) {
    if (!file) return '';
    busy++; $('save').disabled=true; notice('Envoi du fichier…');
    try {const data=await transferFile(file,p=>notice(`Envoi du fichier : ${p} %`));notice('Fichier ajouté. Publie pour enregistrer.');return data.url; }
    catch(e){notice(e.message);return '';}finally{busy--; $('save').disabled=busy>0;}
}
function element(tag,text,cls){const e=document.createElement(tag);if(text!==undefined)e.textContent=text;if(cls)e.className=cls;return e;}
function button(text,action,label){const b=element('button',text);b.type='button';b.onclick=action;if(label)b.setAttribute('aria-label',label);return b;}
function field(parent,item,key,label,type='text',options){const wrap=element('label',label),input=document.createElement(options?'select':'input');if(options){options.forEach(o=>{const opt=element('option',o);opt.value=o;input.append(opt);});}else input.type=type;input.value=item[key]??'';if(type==='number'){input.min=0;input.max=3600;}input.oninput=()=>{item[key]=type==='number'?Number(input.value):input.value;if(key==='title')item.titleFromFilename=false;change();};wrap.append(input);parent.append(wrap);return input;}
function fileField(parent,item,key,label,accept,input){const wrap=element('label',label),f=document.createElement('input');f.type='file';f.accept=accept;f.onchange=async()=>{const url=await upload(f.files[0]);if(url){item[key]=url;input.value=url;change();}f.value='';};wrap.append(f);parent.append(wrap);}
function entryHeader(list,i,label,rerender){const h=element('div',undefined,'entry-head');h.append(element('strong',label),button('↑',()=>move(-1),'Monter'),button('↓',()=>move(1),'Descendre'),button('×',()=>{list.splice(i,1);rerender();change();},'Supprimer'));function move(n){const j=i+n;if(j<0||j>=list.length)return;[list[i],list[j]]=[list[j],list[i]];rerender();change();}return h;}
function drawLinks(){
    const host=$('link-list');host.replaceChildren();
    draft.links.forEach((l,i)=>{
        const card=element('div',undefined,'entry'),head=entryHeader(draft.links,i,l.label||'Nouveau lien',drawLinks);
        if(l.image){const img=element('img');img.src=l.image;img.alt='';img.className='link-image';head.prepend(img);}
        card.append(head);
        const f=element('div',undefined,'fields');field(f,l,'label','Nom');field(f,l,'icon','Icône par défaut','text',['github','globe','discord','instagram','tiktok','youtube','spotify','link']);field(card,l,'url','URL HTTPS');card.append(f);
        const image=field(card,l,'image','URL de l’image personnalisée');image.placeholder='https://…';
        const zone=element('div',undefined,'link-drop'),picker=element('input');picker.type='file';picker.accept='image/png,image/jpeg,image/webp,image/gif';picker.hidden=true;
        const select=button('Choisir une image',()=>picker.click());zone.append(element('span','Glisse une image ici'),select,picker);card.append(zone);
        async function setImage(file){if(!file)return;if(!/\.(png|jpe?g|webp|gif)$/i.test(file.name))return notice('Choisis une image PNG, JPG, WEBP ou GIF.');const url=await upload(file);if(url&&draft.links.includes(l)){l.image=url;drawLinks();change();}}
        picker.onchange=()=>setImage(picker.files[0]);zone.ondragover=e=>{e.preventDefault();zone.classList.add('dragging');};zone.ondragleave=()=>zone.classList.remove('dragging');zone.ondrop=e=>{e.preventDefault();zone.classList.remove('dragging');setImage(e.dataTransfer.files[0]);};
        if(l.image)card.append(button('Retirer l’image personnalisée',()=>{l.image='';drawLinks();change();}));host.append(card);
    });
}
function drawTracks(){
    const host=$('track-list');host.replaceChildren();
    draft.tracks.forEach((t,i)=>{
        const card=element('div',undefined,'entry'),head=entryHeader(draft.tracks,i,`${i+1}. ${t.title||'Sans titre'}`,drawTracks);
        if(t.cover){const img=element('img');img.src=t.cover;img.alt='';head.prepend(img);}
        card.append(head);
        const fields=element('div',undefined,'fields');field(fields,t,'title','Titre');field(fields,t,'artist','Artiste');field(fields,t,'start','Départ audio (secondes)','number');card.append(fields);
        const audio=element('audio');audio.controls=true;audio.preload='none';audio.src=t.audio;card.append(audio);
        const replace=element('label','Remplacer le fichier audio'),file=element('input');file.type='file';file.accept='.mp3,.wav,.ogg,.m4a,.flac';replace.append(file);card.append(replace);
        file.onchange=async()=>{const f=file.files[0];if(!f)return;try{const result=await uploadAudio(f);if(!draft.tracks.includes(t))return;t.audio=result.audio;t.title=result.title;t.titleFromFilename=result.titleFromFilename;t.artist=result.artist;t.spotify='';if(result.cover)t.cover=result.cover;drawTracks();change();}catch(e){notice(e.message);}};
        const cover=field(card,t,'cover','URL de pochette');fileField(card,t,'cover','Importer une pochette','image/png,image/jpeg,image/webp,image/gif',cover);
        const metadata=element('div',undefined,'spotify-metadata');
        metadata.append(element('strong','Informations Spotify (facultatif)'),element('p','Complète le titre, l’artiste et la pochette sans changer le fichier audio.','hint'));
        const link=field(metadata,t,'spotify','Lien du titre Spotify','url');link.placeholder='https://open.spotify.com/track/...';
        const option=element('label',undefined,'spotify-option'),overwrite=element('input');overwrite.type='checkbox';option.append(overwrite,document.createTextNode(' Remplacer aussi les informations existantes'));metadata.append(option);
        const result=element('p','','hint');result.setAttribute('role','status');
        const fetchButton=button('Récupérer les informations',async()=>{
            if(!link.value.trim())return notice('Colle le lien Spotify du morceau.');
            const replaceExisting=overwrite.checked, originalAudio=t.audio, originalLink=link.value;
            busy++;$('save').disabled=true;fetchButton.disabled=true;result.textContent='Recherche des informations…';
            try{
                const data=await api('spotify-metadata','POST',{url:originalLink});
                if(!draft.tracks.includes(t)||t.audio!==originalAudio||t.spotify!==originalLink)return;
                if(data.title&&(replaceExisting||!t.title.trim()||t.title==='Sans titre'||t.titleFromFilename)){t.title=data.title;t.titleFromFilename=false;}
                if(data.artist&&(replaceExisting||!t.artist))t.artist=data.artist;
                if(data.cover&&(replaceExisting||!t.cover))t.cover=data.cover;
                t.spotify=data.spotify;drawTracks();change();
                const missing=[!data.title?'titre':'',!data.artist?'artiste':'',!data.cover?'pochette':''].filter(Boolean);
                notice(missing.length?'Informations récupérées. Non disponible : '+missing.join(', ')+'.':'Informations Spotify récupérées.');
            }catch(e){result.textContent=e.message;notice(e.message);}finally{busy--;$('save').disabled=busy>0;fetchButton.disabled=false;}
        });metadata.append(fetchButton,result);card.append(metadata);host.append(card);
    });
}
const audioExtensions=/\.(mp3|wav|ogg|m4a|flac)$/i;
async function uploadAudio(file){
    if(!audioExtensions.test(file.name))throw new Error('Format audio non pris en charge.');
    if(file.size>100*1024*1024)throw new Error('Fichier trop volumineux.');
    busy++;$('save').disabled=true;
    try{const data=await transferFile(file,p=>{const status=$('import-status');status.hidden=false;status.textContent=`${file.name} : ${p} %`;});return {title:data.title||file.name.replace(audioExtensions,''),artist:data.artist||'',audio:data.url,cover:data.cover||'',start:0,titleFromFilename:data.titleFromFilename??true,spotify:''};}
    finally{busy--;$('save').disabled=busy>0;}
}
let importing=false;
async function importAudio(files){
    if(importing||!draft)return;
    const items=Array.from(files);if(!items.length)return;
    importing=true;busy++;$('save').disabled=true;$('choose-audio').disabled=true;$('audio-drop').classList.add('uploading');
    const status=$('import-status');status.hidden=false;let added=0;const errors=[];
    try{
        for(let i=0;i<items.length;i++){
            const file=items[i];status.textContent=`Import ${i+1}/${items.length} : ${file.name}`;
            if(draft.tracks.length>=100){errors.push('Limite de 100 titres atteinte.');break;}
            try{draft.tracks.push(await uploadAudio(file));added++;drawTracks();change();}catch(e){errors.push(`${file.name} : ${e.message}`);}
        }
        status.textContent=[`${added} titre(s) ajouté(s).`,...errors].join('\n');
    }finally{importing=false;busy--;$('save').disabled=busy>0;$('choose-audio').disabled=false;$('audio-drop').classList.remove('uploading');$('audio-files').value='';}
}
$('add-bundled').onclick=async()=>{
    if(!draft||busy)return;
    try{
        const tracks=await api('bundled-tracks');
        const missing=tracks.filter(t=>!draft.tracks.some(x=>x.audio===t.audio||(x.title.trim().toLowerCase()===t.title.toLowerCase()&&x.artist.trim().toLowerCase()===t.artist.toLowerCase())));
        const added=missing.slice(0,100-draft.tracks.length);
        if(added.length){draft.tracks.push(...added);drawTracks();change();notice(`${added.length} titre(s) ajouté(s). Publie pour enregistrer.`);}
        else notice(missing.length?'Limite de 100 titres atteinte.':'Les trois morceaux sont déjà dans ta playlist.');
    }catch(e){notice(e.message);}
};
const drop=$('audio-drop');
$('choose-audio').onclick=()=>$('audio-files').click();
$('audio-files').onchange=e=>importAudio(e.target.files);
drop.ondragover=e=>{e.preventDefault();if(!importing){e.dataTransfer.dropEffect='copy';drop.classList.add('dragging');}};
drop.ondragleave=e=>{if(!drop.contains(e.relatedTarget))drop.classList.remove('dragging');};
drop.ondrop=e=>{e.preventDefault();drop.classList.remove('dragging');importAudio(e.dataTransfer.files);};
window.addEventListener('dragover',e=>{if(Array.from(e.dataTransfer.types).includes('Files'))e.preventDefault();});
window.addEventListener('drop',e=>{if(e.dataTransfer.files.length)e.preventDefault();});
async function openStudio(){draft=await api('profile');$('login').hidden=true;$('studio').hidden=false;$('save').hidden=false;$('logout').hidden=false;bindFields();drawLinks();drawTracks();preview();dirty=false;}
$('login-form').onsubmit=async e=>{e.preventDefault();$('login-error').textContent='';try{const s=await api('login','POST',{password:$('password').value});csrf=s.csrf;$('password').value='';await openStudio();}catch(e){$('login-error').textContent=e.message;}};
$('logout').onclick=async()=>{if(busy)return notice('Un import est en cours.');if(dirty&&!confirm('Quitter sans publier les changements ?'))return;try{await api('logout','POST',{});dirty=false;location.reload();}catch(e){notice(e.message);}};
$('save').onclick=async()=>{if(busy)return;if(draft.links.some(l=>!l.url.trim())){notice('Complète ou retire les liens vides.');return;}if(draft.tracks.some(t=>!t.audio.trim())){notice('Ajoute un fichier audio à chaque titre.');return;} $('save').disabled=true;try{draft=await api('profile','PUT',draft);dirty=false;bindFields();drawLinks();drawTracks();preview();$('save').textContent='Publier';notice('Profil publié !');}catch(e){notice(e.message);}finally{$('save').disabled=busy>0;}};
document.querySelectorAll('[data-tab]').forEach(b=>b.onclick=()=>{const tab=b.dataset.tab;document.querySelectorAll('[data-tab]').forEach(x=>x.classList.toggle('active',x===b));document.querySelectorAll('.tab').forEach(x=>x.hidden=x.id!==tab);$('heading').textContent=tabs[tab][0];$('intro').textContent=tabs[tab][1];$('studio').classList.toggle('analytics-mode',tab==='analytics');if(tab==='analytics')window.loadCardAnalytics?.();});
document.querySelectorAll('[data-upload]').forEach(el=>el.onchange=async()=>{const url=await upload(el.files[0]);if(url){draft[el.dataset.upload]=url;if(el.dataset.upload==='background')draft.backgroundType=el.files[0].type.startsWith('video/')?'video':'image';bindFields();change();}el.value='';});
$('add-link').onclick=()=>{if(draft.links.length>=50)return notice('Limite de 50 liens.');draft.links.push({label:'',url:'',icon:'link',image:''});drawLinks();change();};
window.addEventListener('beforeunload',e=>{if(dirty){e.preventDefault();e.returnValue='';}});
api('session').then(async s=>{csrf=s.csrf;if(s.admin)await openStudio();}).catch(e=>notice(e.message));
