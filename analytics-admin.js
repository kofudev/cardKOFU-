(() => {
    const byId = id => document.getElementById(id);
    const fmt = n => new Intl.NumberFormat('fr-FR').format(n);
    const node = (tag,text,cls) => {const el=document.createElement(tag);if(text!==undefined)el.textContent=text;if(cls)el.className=cls;return el;};
    const duration = n => {n=Math.round(n);return n>=3600?`${Math.floor(n/3600)} h ${Math.floor(n%3600/60)} min`:n>=60?`${Math.floor(n/60)} min ${n%60} s`:`${n} s`;};
    const rate = (a,b) => b ? `${(100*a/b).toFixed(1).replace('.',',')} %` : '—';
    function chart(data){
        const host=byId('stats-chart');host.replaceChildren();
        const max=Math.max(1,...data.flatMap(d=>[d.views,d.clicks]));
        const axis=node('div',undefined,'stats-axis');[max,Math.round(max/2),0].forEach(v=>axis.append(node('span',fmt(v))));
        const plot=node('div',undefined,'stats-plot');
        for(const d of data){const col=node('div',undefined,'stats-col');const bars=node('div',undefined,'stats-bars');for(const metric of ['views','clicks']){const bar=node('div',undefined,'stats-bar '+metric);bar.style.height=`${d[metric]/max*100}%`;bar.title=`${d.day} : ${fmt(d[metric])} ${metric==='views'?'vues':'clics'}`;bars.append(bar);}col.append(bars);plot.append(col);}
        const labels=node('div',undefined,'stats-dates');const indexes=[...new Set([0,Math.floor((data.length-1)/2),data.length-1])];indexes.forEach(i=>labels.append(node('span',data[i].day.slice(5).split('-').reverse().join('/'))));
        const frame=node('div',undefined,'stats-chart-frame');frame.append(axis,plot);host.append(frame,labels);
        const details=node('details');details.append(node('summary','Données quotidiennes'));const rows=node('div',undefined,'stats-daily-rows');data.slice().reverse().forEach(d=>{const r=node('div',undefined,'stats-daily-row');r.append(node('span',d.day),node('span',`${fmt(d.views)} vues`),node('span',`${fmt(d.clicks)} clics`));rows.append(r);});details.append(rows);host.append(details);
    }
    function breakdown(title,rows,total){
        const panel=node('section',undefined,'panel stats-group');panel.append(node('h2',title));
        if(!rows.length)panel.append(node('p','Aucune donnée pour cette période.','hint'));
        rows.forEach(row=>{const line=node('div',undefined,'stats-group-row'), top=node('div',undefined,'stats-group-label'), bar=node('div',undefined,'stats-group-track'),fill=node('div');top.append(node('span',row.name),node('span',`${fmt(row.count)} · ${rate(row.count,total)}`));fill.style.width=`${total?100*row.count/total:0}%`;bar.append(fill);line.append(top,bar);panel.append(line);});return panel;
    }
    function render(data){
        const t=data.totals;byId('stats-live').textContent=`${fmt(t.active)} en ligne (≈)`;
        const metrics=[['Vues',fmt(t.views),'Pages consultées'],['Clics sur les liens',fmt(t.clicks),'Toutes interactions'],['Temps moyen',t.views?duration(t.seconds/t.views):'—','Page visible'],['Temps cumulé',duration(t.seconds),'Toutes les visites'],['Taux d’entrée',rate(t.entered,t.views),'Profil ouvert'],['Taux de clic',rate(t.clicked,t.views),'Visites avec un clic'],['Lectures audio',fmt(t.plays),'Démarrages / reprises'],['Partages',fmt(t.shares),'Lien copié']];
        const kpis=byId('stats-kpis');kpis.replaceChildren();metrics.forEach(([label,value,sub])=>{const c=node('div',undefined,'panel stats-kpi');c.append(node('span',label),node('strong',value),node('small',sub));kpis.append(c);});
        chart(data.daily);
        const groups=byId('stats-groups');groups.replaceChildren();for(const [key,label] of [['browser','Navigateurs'],['os','Systèmes'],['device','Appareils'],['source','Provenance']])groups.append(breakdown(label,data.groups[key],t.views));
        const links=byId('stats-links');links.replaceChildren();if(!data.links.length)links.append(node('p','Aucun clic enregistré.','hint'));data.links.forEach(l=>{const r=node('div',undefined,'stats-link-row'),name=node('div');name.append(node('strong',l.label),node('small',l.domain));r.append(name,node('strong',fmt(l.count)+' clics'));links.append(r);});
    }
    let serial=0;
    async function load(){const requestId=++serial;try{const data=await api('analytics?days='+byId('stats-period').value);if(requestId!==serial)return;render(data);byId('stats-error').textContent='';}catch(e){if(requestId===serial)byId('stats-error').textContent=e.message;}}
    window.loadCardAnalytics=load;
    byId('stats-period').onchange=load;byId('stats-refresh').onclick=load;
    byId('stats-clear').onclick=async()=>{if(!confirm('Effacer définitivement toutes les statistiques ?'))return;try{await api('analytics','DELETE',{});await load();notice('Statistiques effacées.');}catch(e){notice(e.message);}};
    setInterval(()=>{if(!byId('analytics').hidden&&!byId('studio').hidden&&!document.hidden)load();},15000);
})();
