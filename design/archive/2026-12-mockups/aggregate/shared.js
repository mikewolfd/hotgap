const form = document.querySelector('#setup');
const byId = id => document.getElementById(id);
const dollars = n => new Intl.NumberFormat('en-US', {style:'currency',currency:'USD',maximumFractionDigits:0}).format(n);
const signed = n => n === 0 ? dollars(0) : (n < 0 ? '−' : '+') + dollars(Math.abs(n));
const labels = ['Work pay','Second adult’s pay','Other income','Taxes','Food assistance','Child-care help','Child-care bill','Health premiums'];
let active;
let selection = 'compare';
let phase = 'start';
let shifts = 0;
function read() {
  const fields = form.elements;
  const number = name => fields[name].valueAsNumber || Number(fields[name].value) || 0;
  const factor = {year:1,month:12,hour:number('hours') * 52}[fields.period.value];
  return {
    current:Math.round(number('current') * factor), proposed:Math.round(number('proposed') * factor),
    adults:number('adults'), children:number('children'), spouse:number('adults') === 2 ? number('spouse') : 0,
    other:number('other') * 12, care:number('care') * 12, health:number('health') * 12,
    careHelp:fields.careHelp.checked, foodHelp:fields.foodHelp.checked, timing:fields.timing.value, renewal:fields.renewal.value
  };
}
function limit(h) { return 29000 + 2000 * h.adults + 2000 * h.children - h.spouse - h.other; }
function defers(h) { return Boolean(h.timing === 'renewal' && h.careHelp && h.children && h.care && h.current < limit(h)); }
function at(pay, h, period = phase) {
  const income = pay + h.spouse + h.other;
  const values = [pay,h.spouse,h.other,-Math.round((pay+h.spouse)*.15),
    h.foodHelp ? Math.max(0,1200-Math.round(Math.max(0,income-34000)*.1)) : 0,
    h.careHelp && h.children && (pay < limit(h) || (period === 'start' && defers(h))) ? Math.min(h.care,2100) : 0,
    -h.care,-h.health];
  return {pay, values, total:values.reduce((sum,value) => sum+value,0)};
}
function updateFields() {
  const h = read();
  byId('hours-row').hidden = form.elements.period.value !== 'hour';
  byId('spouse-row').hidden = h.adults !== 2;
  form.elements.hours.disabled = byId('hours-row').hidden;
  form.elements.spouse.disabled = byId('spouse-row').hidden;
  byId('household-summary').textContent = `${h.adults} adult${h.adults===1?'':'s'} · ${h.children} ${h.children===1?'child':'children'}` + (h.spouse ? ` · ${dollars(h.spouse)} second pay` : '');
  byId('timing-row').hidden = !h.careHelp || !h.children;
  byId('renewal-row').hidden = byId('timing-row').hidden || h.timing !== 'renewal';
  byId('shift-summary').textContent = `${form.elements.shiftHours.value} hours per shift · ${dollars(Number(form.elements.shiftRate.value))}/hour`;
  byId('shift-count').value = shifts;
  document.querySelector('[data-shift="-1"]').disabled = shifts === 0;
  document.querySelector('[data-shift="1"]').disabled = shifts === 14;
  const programs = [h.careHelp && 'Child-care help',h.foodHelp && 'Food assistance'].filter(Boolean);
  byId('benefits-summary').textContent = `${programs.join(' · ') || 'No benefits selected'} · ${dollars((h.care+h.health)/12)}/mo in bills${defers(h) ? ' · At renewal' : ''}`;
}
function comparison(a,b) {
  return `<table class="comparison" aria-label="Annual comparison"><thead><tr><th scope="col">Per year</th><th scope="col">Current</th><th scope="col">Proposed</th><th scope="col">Change</th></tr></thead><tbody>
  <tr><th scope="row">Work pay</th><td>${dollars(a.pay)}</td><td>${dollars(b.pay)}</td><td>${signed(b.pay-a.pay)}</td></tr>
  <tr><th scope="row">Household resources</th><td>${dollars(a.total)}</td><td>${dollars(b.total)}</td><td>${signed(b.total-a.total)}</td></tr></tbody></table>`;
}
function renewalLabel(h) {
  if (!h.renewal) return 'Date unknown';
  return new Intl.DateTimeFormat('en-US',{month:'long',year:'numeric',timeZone:'UTC'}).format(new Date(h.renewal + '-01T00:00:00Z'));
}
function monthlyChange(n) {
  return n === 0 ? 'No change' : `${dollars(Math.abs(n)/12)} ${n<0?'less':'more'} / month`;
}
function render() {
  const h = active, a = at(h.current,h), b = at(h.proposed,h), delta = b.total-a.total;
  const end = at(h.proposed,h,'renewal').total - a.total;
  const start = at(h.proposed,h,'start').total - a.total;
  const showTiming = defers(h) && (start !== end || phase === 'renewal');
  byId('answer').innerHTML = `<p class="context">Example household · ${h.adults} adult${h.adults===1?'':'s'}, ${h.children} ${h.children===1?'child':'children'}</p>
  <h2>${delta === 0 ? 'Your resources stay the same' : `Your household has <span class="${delta<0?'loss':''}">${dollars(Math.abs(delta)/12)} ${delta<0?'less':'more'}</span> a month`}</h2>
  ${showTiming ? `<div class="timing" role="group" aria-label="When changes happen">
    <button type="button" data-phase="start" aria-pressed="${phase==='start'}"><span>When pay changes</span><strong>${monthlyChange(start)}</strong></button>
    <button type="button" data-phase="renewal" aria-pressed="${phase==='renewal'}"><span>At renewal · ${renewalLabel(h)}</span><strong>${monthlyChange(end)}</strong></button>
  </div>` : ''}
  ${showTiming && !h.renewal ? '<div class="source-note">Check your child-care assistance notice for the renewal date.</div>' : ''}
  <div class="compare-controls"><span class="sub">Income and benefits after taxes, child care, and health premiums.</span><a href="#setup">Edit starting point ↑</a></div>${comparison(a,b)}`;
  renderChart();
  renderBreakdown();
}
function renderChart() {
  const h = active, threshold = limit(h);
  const timing = phase === 'renewal' ? 'At renewal.' : 'When pay changes.';
  const pending = !byId('pending').hidden;
  byId('chart-help').textContent = timing + (pending
    ? ' Update the comparison to use your edited starting point.'
    : ' Click the chart to try a new pay amount, or choose a marked point to inspect its dollars.');
  const width = 720, height = 244, left = 65, right = 703, top = 28, bottom = 197;
  const span = Math.max(3000,Math.abs(h.proposed-h.current)*.33);
  const minPay = Math.max(0,Math.floor((Math.min(h.current,h.proposed)-span)/1000)*1000);
  const maxPay = Math.ceil((Math.max(h.current,h.proposed)+span)/1000)*1000;
  const hasCliff = h.careHelp && h.children && h.care && !(phase === 'start' && defers(h)) && threshold > minPay && threshold < maxPay;
  const knots = [minPay,maxPay,...(hasCliff ? [threshold-1,threshold] : [])];
  for (const income of [34000,46000]) {
    const pay = income-h.spouse-h.other;
    if (pay > minPay && pay < maxPay) knots.push(pay);
  }
  const points = knots.sort((a,b)=>a-b).map(pay=>at(pay,h));
  const floor = Math.min(...points.map(p=>p.total)), ceiling = Math.max(...points.map(p=>p.total));
  const pad = Math.max(500,(ceiling-floor)*.12);
  const y0 = floor-pad, y1 = ceiling+pad;
  const x = pay => left+(pay-minPay)/(maxPay-minPay)*(right-left);
  const y = total => bottom-(total-y0)/(y1-y0)*(bottom-top);
  const curve = points.map(p=>`${x(p.pay)},${y(p.total)}`).join(' ');
  const short = n => Math.abs(n)>=1000 ? (n<0?'−':'')+'$'+(Math.abs(n)/1000).toFixed(Math.abs(n)>=10000?0:1)+'k' : dollars(n);
  const grid = [0,.25,.5,.75,1].map(f=>{
    const py=bottom-(bottom-top)*f;
    return `<line class="grid" x1="${left}" y1="${py}" x2="${right}" y2="${py}"/><text x="${left-9}" y="${py+4}" text-anchor="end">${short(y0+(y1-y0)*f)}</text>`;
  }).join('');
  const ticks = [0,.25,.5,.75,1].map(f=>`<text x="${left+(right-left)*f}" y="${bottom+19}" text-anchor="${f===1?'end':f===0?'start':'middle'}">${short(minPay+(maxPay-minPay)*f)}</text>`).join('');
  const marks = [['current','Current pay',at(h.current,h)],['proposed','Proposed pay',at(h.proposed,h)]];
  if(h.current === h.proposed) marks.splice(1,1);
  if(hasCliff) marks.push(['cliff','1 · Child-care help ends',at(threshold,h)]);
  byId('chart').dataset.minPay = minPay;
  byId('chart').dataset.maxPay = maxPay;
  byId('chart').innerHTML = `<svg viewBox="0 0 ${width} ${height}" role="img" aria-label="Household resources by annual work pay. Exact values are in the breakdown.">
  <text x="${left}" y="14">Household resources / year</text>
  <polygon class="area" points="${left},${bottom} ${curve} ${right},${bottom}"/>${grid}
  ${marks.map(([, , p])=>`<line class="guide" x1="${x(p.pay)}" x2="${x(p.pay)}" y1="${y(p.total)}" y2="${bottom}"/>`).join('')}
  <polyline class="moneyline" points="${curve}"/>
  ${hasCliff?`<line class="drop" x1="${x(threshold-1)}" x2="${x(threshold)}" y1="${y(at(threshold-1,h).total)}" y2="${y(at(threshold,h).total)}"/>`:''}
  ${ticks}<text x="${(left+right)/2}" y="239" text-anchor="middle">Work pay / year</text></svg>` +
  marks.map(([key,label,p])=>`<button type="button" class="chartbutton" data-pick="${key}" aria-label="${label}, ${dollars(p.pay)} pay and ${dollars(p.total)} resources" style="left:${x(p.pay)/width*100}%;top:${y(p.total)/height*100}%"><span class="dot" aria-hidden="true">${key==='cliff'?'1':''}</span></button>`).join('');
  byId('legend').innerHTML = [['compare','Pay comparison'],...marks].map(([key,label,p])=>`<button type="button" data-pick="${key}">${label}${p?' · '+dollars(p.pay):''}</button>`).join('');
}
function renderBreakdown() {
  const h = active, threshold = limit(h);
  const cliff = selection==='cliff', compare = selection==='compare' || cliff;
  const a = at(cliff?threshold-1:selection==='proposed'?h.proposed:h.current,h);
  const b = at(cliff?threshold:h.proposed,h);
  const title = {compare:'What changes between the two pay amounts',cliff:'1 · Child-care help ends',current:'At your current pay',proposed:'At your proposed pay'}[selection];
  const note = cliff ? `At ${dollars(threshold)} in annual work pay, this example loses child-care help ${h.timing === 'renewal' ? 'at renewal' : 'when pay changes'}.` : compare ? `Annual amounts ${phase === 'renewal' ? 'at renewal' : 'when pay changes'}. The monthly headline is one-twelfth of the annual difference.` : `Annual amounts at ${dollars(a.pay)} in work pay.`;
  const row = (label,x,y) => `<tr><th scope="row">${label}</th><td>${dollars(x)}</td>${compare?`<td>${dollars(y)}</td><td>${signed(y-x)}</td>`:''}</tr>`;
  byId('explain').innerHTML = `<h3>${title}</h3><p role="status">${note}</p><table class="breakdown" aria-label="${title}"><thead><tr><th scope="col">Per year</th><th scope="col">${compare?cliff?'Before':'Current':'Amount'}</th>${compare?`<th scope="col">${cliff?'At limit':'Proposed'}</th><th scope="col">Change</th>`:''}</tr></thead><tbody>${labels.map((label,i)=>a.values[i] || (compare && b.values[i]) ? row(label,a.values[i],b.values[i]) : '').join('')}${row('Household resources',a.total,b.total)}</tbody></table>`;
  for(const button of document.querySelectorAll('[data-pick]')) button.setAttribute('aria-pressed',String(button.dataset.pick===selection));
}
function updateShiftPay() {
  const h = read();
  const fields = form.elements;
  const factor = {year:1,month:12,hour:Number(fields.hours.value)*52}[fields.period.value];
  if (!factor) return;
  const extra = shifts * Number(fields.shiftHours.value) * Number(fields.shiftRate.value) * 52;
  fields.proposed.value = ((h.current+extra)/factor).toFixed(2);
}
form.addEventListener('input',event=>{
  if (event.target.name === 'proposed') shifts = 0;
  else if (shifts && ['current','period','hours','shiftHours','shiftRate'].includes(event.target.name)) updateShiftPay();
  updateFields();
  byId('pending').hidden=false;
  renderChart();
  renderBreakdown();
});
form.addEventListener('click',event=>{
  const button=event.target.closest('[data-shift]');
  if (!button) return;
  shifts=Math.max(0,Math.min(14,shifts+Number(button.dataset.shift)));
  updateShiftPay();
  updateFields();
  byId('pending').hidden=false;
  renderChart();
  renderBreakdown();
});
function apply() {
  updateFields();active=read();selection='compare';phase='start';byId('pending').hidden=true;render();
}
form.addEventListener('submit',event=>{
  event.preventDefault();
  apply();
  const answer=byId('answer');
  answer.classList.remove('flash');
  requestAnimationFrame(()=>answer.classList.add('flash'));
  answer.tabIndex=-1;
  answer.focus();
});
form.addEventListener('reset',()=>{shifts=0;requestAnimationFrame(apply);});
document.querySelector('.results').addEventListener('click',event=>{
  const timing=event.target.closest('[data-phase]');
  if(timing) {
    phase=timing.dataset.phase;
    selection='compare';
    render();
    document.querySelector(`[data-phase="${phase}"]`)?.focus();
    return;
  }
  const target=event.target.closest('[data-pick]');
  if(!target) {
    const plot = event.target.closest('#chart svg');
    if (!plot || !byId('pending').hidden) return;
    const box = plot.getBoundingClientRect();
    const coordinates = [(event.clientX-box.left)/box.width*720,(event.clientY-box.top)/box.height*244];
    const [horizontal,vertical] = coordinates;
    if (horizontal < 65 || horizontal > 703 || vertical < 28 || vertical > 197) return;
    const {minPay,maxPay}=byId('chart').dataset;
    const pay = Math.round((Number(minPay) + (Number(maxPay)-Number(minPay))*(horizontal-65)/(703-65))/100)*100;
    const fields=form.elements;
    const factor={year:1,month:12,hour:Number(fields.hours.value)*52}[fields.period.value];
    fields.proposed.value=(pay/factor).toFixed(2);
    shifts=0;
    updateFields();
    active=read();
    selection='compare';
    render();
    return;
  }
  selection=target.dataset.pick;
  renderBreakdown();
});
apply();
