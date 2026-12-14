/* Ticket Jumper — deterministic geometry and historical shape ledger.
   Runs inside ComboPiece. It never changes source draw records or bonus-ball geometry. */
(() => {
  "use strict";
  const SESSIONS = ["morning", "day", "evening", "night"];
  const GAMES = {
    pick3: { title:"Pick 3", count:3, min:0, max:9, sessions:true, paths:s=>[`data/pick3${s}.data`] },
    daily4: { title:"Daily 4", count:4, min:0, max:9, sessions:true, paths:s=>[`daily4-sum-family-queue/data/daily4${s}.data`] },
    cashfive: { title:"Cash Five", count:5, min:1, max:35, paths:()=>["cash-five-sum-family-queue/data/cashfive.data"] },
    lottotexas: { title:"Lotto Texas", count:6, min:1, max:54, paths:()=>["lotto-texas-sum-family-queue/data/lottotexas.data"] },
    twostep: { title:"Texas Two Step", count:4, min:1, max:35, special:"Bonus Ball", specialIndex:8, paths:()=>["texas-two-step-sum-family-queue/data/texastwostep.data"] },
    allornothing: { title:"All or Nothing", count:12, min:1, max:24, sessions:true, paths:s=>[`all-or-nothing-sum-family-queue/data/allornothing${s}.data`] },
    powerball: { title:"Powerball", count:5, min:1, max:69, special:"Powerball", specialIndex:9, paths:()=>["powerball-sum-family-queue/data/powerball.data"] },
    megamillions: { title:"Mega Millions", count:5, min:1, max:70, special:"Mega Ball", specialIndex:9, paths:()=>["mega-millions-sum-family-queue/data/megamillions.data"] }
  };
  const state = { game:"pick3", session:"morning", rows:[], index:-1, loading:false, error:"", source:"" };
  const esc = v => String(v ?? "").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  const pad = n => String(n).padStart(2,"0");
  const iso = (m,d,y) => `${y}-${pad(m)}-${pad(d)}`;
  const dateLabel = d => { const [y,m,day]=d.split("-"); return `${m}/${day}/${y}`; };
  const config = () => GAMES[state.game];
  const key = a => a.join(",");
  const display = (g,a) => g.max<=9 ? a.join("") : a.map(n=>String(n).padStart(2,"0")).join(" · ");
  function parseLine(line,g,session){
    const c=line.split(",").map(x=>x.trim().replace(/^"|"$/g,""));
    const m=+c[1],d=+c[2],y=+c[3];
    if(!Number.isInteger(m)||!Number.isInteger(d)||!Number.isInteger(y)||y<1900||m<1||m>12||d<1||d>31) return null;
    const date=iso(m,d,y);
    // Match ComboPiece's historical Lotto Texas five-number rules for this period.
    const mainCount=state.game==="lottotexas" && date>="2003-05-07" && date<="2006-04-22" ? 5 : g.count;
    if(c.length < 4+mainCount) return null;
    const nums=c.slice(4,4+mainCount).map(Number);
    if(nums.length!==mainCount||nums.some(n=>!Number.isInteger(n)||n<g.min||n>g.max)) return null;
    if(g.count>1 && !["pick3","daily4"].includes(state.game) && new Set(nums).size!==nums.length) return null;
    const source=c[0]||"";
    const actualSession=SESSIONS.find(s=>source.toLowerCase().includes(s))||session||"draw";
    let special=null;
    if(g.special && Number.isInteger(+c[g.specialIndex])) special=+c[g.specialIndex];
    return {date,numbers:nums,session:actualSession,special,source,raw:line};
  }
  async function load(){
    state.loading=true; state.error=""; render();
    try{
      const g=config();
      const paths=g.sessions?g.paths(state.session):g.paths();
      const responses=await Promise.all(paths.map(async p=>{
        const r=await fetch(p,{cache:"no-store"});
        if(!r.ok) throw new Error(`Could not load ${p} (${r.status})`);
        return {p,text:await r.text()};
      }));
      const rows=[];
      for(const item of responses) for(const line of item.text.replace(/^\uFEFF/,"").split(/\r?\n/)){
        if(!line.trim()) continue;
        const row=parseLine(line,g,g.sessions?state.session:"draw");
        if(row) rows.push(row);
      }
      rows.sort((a,b)=>a.date.localeCompare(b.date)||SESSIONS.indexOf(a.session)-SESSIONS.indexOf(b.session));
      state.rows=rows; state.source=paths.join(", "); state.index=rows.length-1;
      if(!rows.length) throw new Error("No valid drawing rows were found in the selected data file.");
    }catch(e){state.rows=[];state.index=-1;state.error=e.message||String(e);}
    state.loading=false; render();
  }
  function pairwiseSignature(points){
    const distances=[];
    for(let i=0;i<points.length;i++) for(let j=i+1;j<points.length;j++){
      const dx=points[j][0]-points[i][0],dy=points[j][1]-points[i][1];
      distances.push(dx*dx+dy*dy);
    }
    return key(distances.sort((a,b)=>a-b));
  }
  function modelFor(draw,g){
    if(state.game==="pick3"||state.game==="daily4"){
      const nums=draw.numbers;
      const deltas=nums.slice(1).map((n,i)=>n-nums[i]);
      const signature=deltas.join(",");
      const linear=deltas.every(n=>n===deltas[0]);
      const points=nums.map((n,i)=>[i,n]);
      const area=state.game==="pick3"?Math.abs(2*nums[1]-nums[0]-nums[2])/2:null;
      const detail=`Position deltas: ${deltas.join(", ")}`+(state.game==="pick3"&&!linear?`; triangle area: ${area} grid unit(s)`:"");
      return {signature,congruence:pairwiseSignature(points),kind:state.game==="pick3"?(linear?"Straight line":"Triangle"):(linear?"Straight progression":"Four-position path"),detail,points,family:nums.slice(),area};
    }
    const sorted=draw.numbers.slice().sort((a,b)=>a-b);
    if(state.game==="allornothing"){
      const full=Array.from({length:24},(_,i)=>i+1);
      const complement=full.filter(n=>!new Set(sorted).has(n));
      const gaps=a=>a.slice(1).map((n,i)=>n-a[i]);
      const selectedGaps=gaps(sorted), complementGaps=gaps(complement);
      const selectedPoints=sorted.map((n,i)=>[i,n]), complementPoints=complement.map((n,i)=>[i,n]);
      return {signature:key(selectedGaps),congruence:pairwiseSignature(selectedPoints),kind:"12-number selected-set spacing",detail:`Selected gaps: ${selectedGaps.join(", ")}`,points:selectedPoints,family:sorted,complement,complementSignature:key(complementGaps),complementCongruence:pairwiseSignature(complementPoints),complementDetail:`Complement gaps: ${complementGaps.join(", ")}`};
    }
    const gaps=sorted.slice(1).map((n,i)=>n-sorted[i]);
    const pairs=[];
    for(let i=0;i<sorted.length;i++) for(let j=i+1;j<sorted.length;j++) pairs.push((sorted[j]-sorted[i])**2);
    pairs.sort((a,b)=>a-b);
    const points=sorted.map((n,i)=>[i,n]);
    return {signature:key(gaps),congruence:pairwiseSignature(points),kind:"Sorted-number spacing shape",detail:`Adjacent gaps: ${gaps.join(", ")}`,points,family:sorted,pairwise:key(pairs)};
  }
  function sameDraw(a,b){return key(a.numbers)===key(b.numbers);}
  function priorRows(index){
    const target=state.rows[index];
    if(!target) return [];
    // Date-level cutoff: no same-date leakage when the feed has no reliable intraday ordering.
    return state.rows.slice(0,index).filter(r=>r.date<target.date);
  }
  function summarize(index){
    const g=config(), target=state.rows[index], prior=priorRows(index);
    if(!target) return null;
    const shape=modelFor(target,g);
    const grouped=prior.map(draw=>({draw,shape:modelFor(draw,g)}));
    const exact=grouped.filter(x=>x.shape.signature===shape.signature);
    const exactDraws=exact.length;
    const congruent=grouped.filter(x=>x.shape.congruence===shape.congruence);
    const distinct=new Map();
    for(const x of exact){const k=key(x.draw.numbers); if(!distinct.has(k)) distinct.set(k,x.draw);}
    const exactCombos=[...distinct.values()].sort((a,b)=>a.date.localeCompare(b.date));
    const candidates=exactCombos.filter(d=>!sameDraw(d,target));
    let complementary=[];
    if(state.game==="allornothing"){
      complementary=grouped.filter(x=>x.shape.complementSignature===shape.complementSignature);
    }
    const specialPrior=target.special==null?[]:prior.filter(d=>d.special===target.special);
    const specialCount=target.special==null?0:specialPrior.length;
    const complementCongruent=state.game==="allornothing"?grouped.filter(x=>x.shape.complementCongruence===shape.complementCongruence):[];
    return {target,prior,shape,exact,exactDraws,congruent,exactCombos,candidates,complementary,complementCongruent,specialCount,specialPrior};
  }
  function plotSvg(values,min,max,label){
    const span=Math.max(1,max-min);
    const points=values.map((v,i)=>[42+(values.length<=1?0:i*516/(values.length-1)),126-((v-min)/span)*100]);
    const coords=points.map(p=>p.join(",")).join(" ");
    const marks=points.map((p,i)=>`<circle cx="${p[0]}" cy="${p[1]}" r="5" /><text x="${p[0]}" y="${Math.max(15,p[1]-10)}" text-anchor="middle">${values[i]}</text>`).join("");
    return `<div class="tj-plot"><strong>${esc(label)}</strong><svg viewBox="0 0 600 155" role="img" aria-label="${esc(label)}"><line x1="36" y1="132" x2="564" y2="132" /><line x1="36" y1="12" x2="36" y2="132" /><polyline points="${coords}" />${marks}</svg><small>Horizontal axis: ordered digit position or sorted-number rank. Vertical axis: drawn number.</small></div>`;
  }
  function shapeRows(summary){
    const rows=summary.exact.slice().reverse().slice(0,60);
    if(!rows.length) return '<tr><td colspan="3">No earlier exact shape matches in this selected history.</td></tr>';
    return rows.map(x=>`<tr><td>${dateLabel(x.draw.date)}</td><td class="tj-number">${esc(display(config(),x.draw.numbers))}</td><td>${esc(x.shape.detail)}</td></tr>`).join("");
  }
  function candidateRows(summary){
    const rows=summary.candidates.slice().reverse();
    if(!rows.length) return '<p class="tj-muted">No earlier distinct historical combinations share this exact shape.</p>';
    return `<div class="tj-candidates">${rows.map(d=>`<span>${esc(display(config(),d.numbers))}</span>`).join("")}</div>`;
  }
  function render(){
    const host=document.getElementById("featureContent"); if(!host) return;
    const g=config();
    if(state.loading){host.innerHTML='<section class="panel tj-panel"><h3>Ticket Jumper</h3><p>Loading the selected game history…</p></section>';return;}
    if(state.error){host.innerHTML=`<section class="panel tj-panel"><h3>Ticket Jumper</h3><p class="tj-error">${esc(state.error)}</p><button type="button" id="tjRetry">Retry loading history</button></section>`;document.getElementById("tjRetry")?.addEventListener("click",load);return;}
    const summary=summarize(state.index);
    if(!summary){host.innerHTML='<section class="panel tj-panel"><h3>Ticket Jumper</h3><p>No drawing selected.</p></section>';return;}
    const t=summary.target, s=summary.shape;
    const sessionControl=g.sessions?`<label>Session <select id="tjSession">${SESSIONS.map(x=>`<option value="${x}" ${x===state.session?"selected":""}>${x[0].toUpperCase()+x.slice(1)}</option>`).join("")}</select></label>`:"";
    const drawStart=Math.max(0,state.index-200), drawEnd=Math.min(state.rows.length,state.index+201);
    const drawOptions=state.rows.slice(drawStart,drawEnd).map((r,offset)=>{const i=drawStart+offset;return `<option value="${i}" ${i===state.index?"selected":""}>${dateLabel(r.date)} — ${esc(display(g,r.numbers))}</option>`;}).join("");
    const geometryPlot=state.game==="allornothing"
      ? plotSvg(s.family,g.min,g.max,"Selected 12-number shape")+plotSvg(s.complement,g.min,g.max,"Complement 12-number shape")
      : plotSvg(t.numbers.length===g.count && (state.game==="pick3"||state.game==="daily4") ? t.numbers : s.family,g.min,g.max,"Main-number geometry");
    const bonus=t.special==null?"Not present in source row":`${t.special} · appeared ${summary.specialCount} time(s) in earlier eligible draws`;
    const allOrNothing=state.game==="allornothing"?`<div class="tj-stat"><span>Complement shape</span><strong>${esc(s.complementSignature)}</strong><small>${esc(s.complementDetail)}</small><p>${summary.complementary.length} prior exact complement-gap matches · ${summary.complementCongruent.length} congruent complement shapes</p></div>`:"";
    const pick3=state.game==="pick3"?`<div class="tj-stat"><span>Grid geometry</span><strong>10 × 3</strong><small>Digit rows 0–9; columns retain hundreds, tens, units identity.</small></div>`:"";
    const daily4=state.game==="daily4"?`<div class="tj-stat"><span>Grid geometry</span><strong>10 × 4</strong><small>Digit rows 0–9; all four digit positions remain ordered.</small></div>`:"";
    const bonusBlock=g.special?`<div class="tj-stat"><span>${esc(g.special)} · separate track</span><strong>${esc(bonus)}</strong><small>Special ball is excluded from the main-number shape signature.</small></div>`:"";
    host.innerHTML=`
      <section class="panel tj-panel">
        <div class="tj-head"><div><h3>Ticket Jumper</h3><p class="panel-note">Deterministic geometry and historical shape comparison for ${esc(g.title)}. This is a historical classification tool, not a claim that a shape predicts a random draw.</p></div><span class="tj-source">ComboPiece · ${esc(state.source)}</span></div>
        <div class="tj-toolbar">${sessionControl}<label>Drawing <select id="tjDraw">${drawOptions}</select></label><small class="tj-source">Showing a 401-draw window; Previous/Next traverses full history.</small><button type="button" id="tjPrevious" ${state.index<=0?"disabled":""}>Previous</button><button type="button" id="tjNext" ${state.index>=state.rows.length-1?"disabled":""}>Next</button></div>
        <div class="tj-stats">
          <div class="tj-stat"><span>Selected drawing</span><strong>${dateLabel(t.date)} · ${esc(t.session)}</strong><small class="tj-number">${esc(display(g,t.numbers))}</small></div>
          <div class="tj-stat"><span>Geometry class</span><strong>${esc(s.kind)}</strong><small>${esc(s.detail)}</small></div>
          <div class="tj-stat"><span>Exact position-aware matches</span><strong>${summary.exactDraws}</strong><small>${summary.exactCombos.length} distinct historical combinations · ${summary.prior.length} eligible earlier draws</small></div>
          <div class="tj-stat"><span>Congruent shape matches</span><strong>${summary.congruent.length}</strong><small>Pairwise squared-distance signature; orientation and position order ignored.</small></div>
          ${pick3}${daily4}${allOrNothing}${bonusBlock}
        </div>
        ${geometryPlot}
        <h4>Historical candidates with this exact shape</h4>
        <p class="tj-note">Candidates below are distinct combinations already observed before the selected drawing date. They are historical examples, not generated forecasts. Same-date records are excluded to prevent time-order leakage.</p>
        ${candidateRows(summary)}
        <h4>Prior exact-shape ledger</h4>
        <div class="tj-table-wrap"><table class="tj-table"><thead><tr><th>Date</th><th>Historical combination</th><th>Shape detail</th></tr></thead><tbody>${shapeRows(summary)}</tbody></table></div>
        <p class="tj-foot">Model: ${state.game==="pick3"||state.game==="daily4"?"ordered position-delta signature; digit positions are never sorted":state.game==="allornothing"?"sorted 12-number selected-set gaps and independently computed 24-number complement gaps":"sorted main-number set with adjacent-gap signature; draw order is not treated as a positional label"}. No randomness, heat score, or Fireball data is used. The source file is not modified.</p>
      </section>`;
    document.getElementById("tjSession")?.addEventListener("change",e=>{state.session=e.target.value;load();});
    document.getElementById("tjDraw")?.addEventListener("change",e=>{state.index=+e.target.value;render();});
    document.getElementById("tjPrevious")?.addEventListener("click",()=>{state.index=Math.max(0,state.index-1);render();});
    document.getElementById("tjNext")?.addEventListener("click",()=>{state.index=Math.min(state.rows.length-1,state.index+1);render();});
  }
  const css=`
    .tj-panel{min-width:0}.tj-plot{margin:.6rem 0;padding:.55rem;border:1px solid var(--line);border-radius:12px;background:#fff}.tj-plot strong{display:block;font-size:.88rem}.tj-plot svg{display:block;width:100%;height:auto;max-height:180px}.tj-plot line{stroke:#a9b9b1;stroke-width:1}.tj-plot polyline{fill:none;stroke:var(--accent);stroke-width:3;stroke-linejoin:round;stroke-linecap:round}.tj-plot circle{fill:var(--accent);stroke:#fff;stroke-width:2}.tj-plot text{fill:var(--ink);font-size:12px;font-weight:700}.tj-plot small{display:block;color:var(--muted);font-size:.76rem}.tj-head{display:flex;justify-content:space-between;gap:1rem;align-items:flex-start}.tj-source{font-size:.72rem;color:var(--muted);overflow-wrap:anywhere;max-width:36%}.tj-toolbar{display:flex;align-items:center;flex-wrap:wrap;gap:.55rem;margin:.7rem 0;padding:.65rem;border:1px solid var(--line);border-radius:12px;background:var(--soft)}.tj-toolbar label{display:flex;align-items:center;gap:.4rem;font-weight:650}.tj-toolbar select,.tj-toolbar button,.tj-panel>button{min-height:40px;padding:.4rem .65rem;border:1px solid #d5e1db;border-radius:10px;background:#fff;color:var(--ink)}.tj-stats{display:grid;grid-template-columns:repeat(auto-fit,minmax(190px,1fr));gap:.55rem;margin:.7rem 0}.tj-stat{min-width:0;padding:.65rem;border:1px solid var(--line);border-radius:12px;background:var(--soft)}.tj-stat>span{display:block;color:var(--muted);font-size:.78rem;font-weight:700}.tj-stat strong{display:block;margin:.2rem 0;font-size:1rem;overflow-wrap:anywhere}.tj-stat small{display:block;color:var(--muted);font-size:.8rem}.tj-stat p{margin:.25rem 0 0;font-size:.82rem}.tj-number{font-variant-numeric:tabular-nums;font-weight:750}.tj-candidates{display:flex;flex-wrap:wrap;gap:.4rem;margin:.4rem 0 .9rem}.tj-candidates span{padding:.35rem .6rem;border:1px solid #b8d8c9;border-radius:9px;background:#f1f8f4;font-weight:750;font-variant-numeric:tabular-nums}.tj-note,.tj-foot{color:var(--muted);font-size:.84rem}.tj-table-wrap{max-height:390px;overflow:auto;border:1px solid var(--line);border-radius:10px}.tj-table{width:100%;min-width:540px;border-collapse:collapse}.tj-table th,.tj-table td{padding:.45rem .55rem;border-bottom:1px solid var(--line);text-align:left}.tj-table th{position:sticky;top:0;background:#f4f8f6}.tj-error{color:#9b3d39}.tj-panel h4{margin:.9rem 0 .3rem}@media(max-width:650px){.tj-head{display:block}.tj-source{display:block;max-width:none;margin-top:.35rem}.tj-toolbar label{width:100%;justify-content:space-between}.tj-toolbar select{max-width:70%}}
  `;
  const style=document.createElement("style");style.textContent=css;document.head.appendChild(style);
  let active=false;
  function gameFromTabs(){
    const activeTab=[...document.querySelectorAll("#gameTabs button")].find(b=>b.classList.contains("active"))||document.querySelector("#gameTabs button");
    const label=(activeTab?.textContent||"Pick 3").toLowerCase();
    return Object.keys(GAMES).find(k=>GAMES[k].title.toLowerCase()===label)||"pick3";
  }
  function addTab(){
    const tabs=document.getElementById("featureTabs"); if(!tabs||tabs.querySelector('[data-ticket-jumper="1"]')) return;
    const b=document.createElement("button");b.type="button";b.textContent="Ticket Jumper";b.dataset.ticketJumper="1";b.setAttribute("aria-label","Open Ticket Jumper geometry and history");tabs.appendChild(b);
  }
  function open(){
    active=true;
    document.querySelectorAll("#featureTabs button").forEach(b=>b.classList.toggle("active",b.dataset.ticketJumper==="1"));
    state.game=gameFromTabs();
    const g=config();
    if(g.sessions && !SESSIONS.includes(state.session)) state.session="morning";
    load();
  }
  document.getElementById("featureTabs")?.addEventListener("click",e=>{
    const b=e.target.closest('[data-ticket-jumper="1"]');if(!b)return;
    e.preventDefault();e.stopPropagation();e.stopImmediatePropagation();open();
  },true);
  const featureHost=document.getElementById("featureContent");
  if(featureHost)new MutationObserver(()=>{
    if(active && !featureHost.querySelector(".tj-panel")){active=false;}
  }).observe(featureHost,{childList:true});
  const tabs=document.getElementById("featureTabs");
  if(tabs)new MutationObserver(()=>{addTab();}).observe(tabs,{childList:true});
  const gameHost=document.getElementById("gameTabs");
  if(gameHost)new MutationObserver(()=>{
    const next=gameFromTabs();
    if(next!==state.game){state.game=next;state.session="morning";state.rows=[];state.index=-1;if(active)load();}
  }).observe(gameHost,{childList:true,subtree:true,attributes:true,attributeFilter:["class"]});
  addTab();
})();
