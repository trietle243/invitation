import {state, keys, invalidate, progress, today, validDate, validateRecords} from './state.js';
const $ = id => document.getElementById(id);
const definitions = [
 ['Where shall we eat?', 'Something delicious is a lovely place to start.', 'tb_hcmc_restaurant', 'name'],
 ['A little coffee break?', 'A cup of something good, and time to linger.', 'tb_hcmc_cafe', 'name'],
 ["What's our next adventure?", 'A little wandering. A little us.', 'tb_post_activities', 'name'],
 ['When are you free?', 'Pick a day you would like to spend together.', 'dim_calendar', 'date_value']
];
let data = {}, config = {}, timer, generation = 0;
const elapsed = [];
function el(tag, text, className) { const node = document.createElement(tag); if (text != null) node.textContent = text; if (className) node.className = className; return node; }
function announce(message) { $('status').textContent = message; }
function cancel() { clearTimeout(timer); generation++; state.runningCell = null; }
function record(i) { return data[keys[i]]?.find(item => item.id === state.selections[keys[i]]); }
function valid(i) { return i === 3 ? validDate(state.selections.date, config.timezone) : Boolean(record(i)); }
function dateLabel(date) { const [y,m,d] = date.split('-').map(Number); return new Intl.DateTimeFormat('en-US',{dateStyle:'full',timeZone:'UTC'}).format(new Date(Date.UTC(y,m-1,d))); }
function goTo(node) { node.focus({preventScroll:true}); node.scrollIntoView({behavior:matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',block:'start'}); }
function sql(i) {
 const code = el('pre'); code.setAttribute('aria-label','Illustrative SQL query');
 const add = (text, cls) => code.append(cls ? el('span',text,cls) : document.createTextNode(text));
 add('SELECT','kw'); add(' *\n'); add('FROM','kw'); add(' '); add(definitions[i][2],'identifier'); add('\n'); add('WHERE','kw'); add(' '+definitions[i][3]+' = ');
 if (valid(i)) { if(i===3) {add('DATE','kw');add(' ');} add("'"+(i===3 ? state.selections.date : record(i).name.replaceAll("'","''"))+"'",'string'); }
 else add(':selected_'+keys[i],'identifier'); add(';'); return code;
}
function refreshCell(i) {
 const cell = $('cell-'+i); cell.setAttribute('aria-busy', String(state.runningCell === i)); cell.querySelector('.code-row pre').replaceWith(sql(i));
 cell.querySelector('.input-label').textContent = state.runningCell===i ? 'In [*]:' : state.executed[i] ? `In [${i+1}]:` : 'In [ ]:';
 const run = cell.querySelector('.run'); run.disabled = !valid(i) || state.runningCell !== null; run.textContent = state.runningCell === i ? 'Running…' : state.executed[i] ? '▶ Run again' : '▶ Run cell';
 if(i===3) {cell.querySelector('input').min=today(config.timezone);cell.querySelector('.hint').textContent=state.selections.date && !valid(i) ? 'Choose today or a future date in Ho Chi Minh City.' : 'Your proposed date · Ho Chi Minh City time';}
 const old = cell.querySelector('.output-row'); if(old) old.remove();
 if(state.executed[i]) {
  const row=el('div',null,'output-row');row.append(el('span',`Out [${i+1}]:`,'gutter'));
  const body=el('div');const grid=el('div',null,'result-grid'); grid.append(el('strong',i===3 ? dateLabel(state.selections.date) : record(i).name));grid.append(el('small',i===3 ? 'Proposed date · '+state.selections.date : record(i).description || 'Selected for our itinerary.'));body.append(grid,el('p',`1 row selected. · Simulated execution (${elapsed[i]} ms)`,'execution-note'));row.append(body);cell.append(row);
 }
}
function sync() {
 const count=progress(); $('progress').textContent=`${count} / 4 cells completed`;$('progress-fill').style.width=`${count*25}%`;$('restart').hidden=!state.started;
 $('kernel-status').textContent=state.runningCell !== null ? 'Simulating execution…' : 'Kernel ready · simulated';
 for(let i=0;i<4;i++){const cell=$('cell-'+i);cell.hidden=!state.started || i>count;refreshCell(i);}
 $('result').hidden=count!==4;if(count===4) renderResult();else $('result').replaceChildren();
}
function select(i,value) {cancel();state.selections[keys[i]]=value;invalidate(i);sync();announce('Selection updated. Run this cell to continue.');}
function run(i) {
 if(state.runningCell!==null || i>progress() || !valid(i)) return;
 cancel();invalidate(i);state.runningCell=i;const token=generation;const start=performance.now();sync();announce(`Cell ${i+1} running. Simulated execution.`);
 timer=setTimeout(()=>{if(token!==generation)return;if(!valid(i)){state.runningCell=null;sync();return;}elapsed[i]=Math.round(performance.now()-start);state.executed[i]=true;state.runningCell=null;sync();announce(`Cell ${i+1} complete. 1 row selected.`);goTo(i<3 ? $('heading-'+(i+1)) : $('result-heading'));},450);
}
function buildCells() {
 $('cells').replaceChildren();definitions.forEach((def,i)=>{
 const cell=el('section',null,'cell');cell.id='cell-'+i;cell.hidden=true;
 const heading=el('div',null,'cell-heading');const h=el('h2',def[0]);h.id='heading-'+i;h.tabIndex=-1;heading.append(h,el('p',def[1]));cell.append(heading);
 const row=el('div',null,'code-row');row.append(el('span','In [ ]:','gutter input-label'),sql(i));cell.append(row);
 const inputs=el('div',null,'inputs');const fieldset=el('fieldset');fieldset.append(el('legend',i===3 ? 'Choose your proposed date' : 'Choose one '+keys[i]));
 if(i===3){const input=el('input');input.type='date';input.min=today(config.timezone);input.setAttribute('aria-label','Proposed date');input.className='date-input';input.setAttribute('aria-describedby','date-hint');input.addEventListener('input',()=>select(i,input.value));fieldset.append(input,el('p','Your proposed date · Ho Chi Minh City time','hint'));}
 else {const cards=el('div',null,'cards');for(const item of data[keys[i]]){
 const card=el('label',null,'card');const radio=el('input');radio.type='radio';radio.name=keys[i];radio.value=item.id;radio.addEventListener('change',()=>select(i,item.id));const content=el('span',null,'card-content');
 if(item.image){const image=el('img');image.alt=item.imageAlt || '';image.loading='lazy';const fallback=()=>{const placeholder=el('span','◇','image-fallback');placeholder.setAttribute('aria-hidden','true');image.replaceWith(placeholder);};image.addEventListener('error',fallback,{once:true});if(!/^(?:https?:|data:|\/\/)/i.test(item.image)) image.src=item.image;else queueMicrotask(fallback);content.append(image);}
 if(!item.image){const icon=el('span','◇','venue-icon');icon.setAttribute('aria-hidden','true');content.append(icon);}
 content.append(el('strong',item.name));for(const value of [item.description,item.district,item.address,item.priceNote])if(value)content.append(el('small',value));card.append(radio,content);cards.append(card);
 }fieldset.append(cards);if(!data[keys[i]].length)fieldset.append(el('p','No options yet. Add records to this dataset to continue.','hint'));}
 if(i===3)fieldset.querySelector('.hint').id='date-hint';
 const button=el('button','▶ Run cell','run');button.addEventListener('click',()=>run(i));inputs.append(fieldset,button);cell.append(inputs);$('cells').append(cell);
 });
}
function payload() {return `It's a date! ♡\nRestaurant: ${record(0).name}\nCafe: ${record(1).name}\nActivity: ${record(2).name}\nDate: ${dateLabel(state.selections.date)} (${state.selections.date})`;}
function showFallback(message, plan){$('share-feedback').textContent=message;$('plan-text').hidden=false;$('plan-text').value=plan;}
function renderResult(){
 const root=$('result');root.replaceChildren();const cell=el('section',null,'cell');const heading=el('h2','Our little plan, together');heading.id='result-heading';heading.tabIndex=-1;const wrap=el('div',null,'cell-heading');wrap.append(heading,el('p','Four choices. One very promising experiment.'));cell.append(wrap);
 const row=el('div',null,'code-row');const code=el('pre');code.append(el('span','import','kw'),document.createTextNode(' pandas '),el('span','as','kw'),document.createTextNode(' pd\n\nour_date = pd.DataFrame([{\n    "restaurant": restaurant,\n    "cafe": cafe,\n    "activity": activity,\n    "date": selected_date,\n    "with": "You ♡"\n}])\n\ndisplay(our_date)'));row.append(el('span','In [5]:','gutter'),code);cell.append(row);
 const output=el('div',null,'output-row');output.append(el('span','Out [5]:','gutter'));const body=el('div');const scroll=el('div',null,'table-scroll');scroll.tabIndex=0;scroll.setAttribute('role','region');scroll.setAttribute('aria-label','Itinerary DataFrame, scroll horizontally to see all columns');const table=el('table');const caption=el('caption','Our selected itinerary','sr-only');table.append(caption);const head=el('thead');const tr=el('tr');['','restaurant','cafe','activity','date','with'].forEach(t=>{const th=el('th',t);th.scope='col';tr.append(th);});head.append(tr);const tbody=el('tbody');const values=el('tr');const index=el('th','0');index.scope='row';values.append(index);[record(0).name,record(1).name,record(2).name,state.selections.date,'You ♡'].forEach(v=>values.append(el('td',v)));tbody.append(values);table.append(head,tbody);scroll.append(table);body.append(scroll,el('p','1 row × 5 columns','df-footer'));output.append(body);cell.append(output);root.append(cell);
 const conclusion=el('section',null,'conclusion');conclusion.append(el('h2','Conclusion'),el('p','All four cells executed successfully.'),el('p','Further research is required, preferably in person. ♡'));
 const confirm=el('button',state.confirmed ? 'Confirmed ♡' : "It's a date ♡");confirm.disabled=state.confirmed;confirm.addEventListener('click',()=>{state.confirmed=true;renderResult();announce('It’s a date! Your itinerary is confirmed locally. Share it to send your plan.');$('copy-plan').focus();});conclusion.append(confirm);
 if(state.confirmed){conclusion.append(el('p','Saved for this visit. Share the plan to let your person know.','hint'));const actions=el('div',null,'actions');const copy=el('button','Copy our date plan','secondary');copy.id='copy-plan';copy.addEventListener('click',async()=>{const token=generation, plan=payload();try{await navigator.clipboard.writeText(plan);if(token!==generation || !state.confirmed)return;$('share-feedback').textContent='Copied. Ready to paste into a message.';announce('Date plan copied.');}catch{if(token===generation && state.confirmed)showFallback('Copy is unavailable. Select and copy the plan below.',plan);}});actions.append(copy);
 if(typeof navigator.share==='function'){const share=el('button','Share our date plan','secondary');share.addEventListener('click',async()=>{const token=generation, plan=payload();try{await navigator.share({title:'Our date plan ♡',text:plan});if(token===generation && state.confirmed)$('share-feedback').textContent='Share action completed.';}catch{if(token===generation && state.confirmed)showFallback('Sharing was closed or unavailable. You can copy the plan below.',plan);}});actions.append(share);}conclusion.append(actions);const feedback=el('p','','hint');feedback.id='share-feedback';feedback.setAttribute('role','status');const text=el('textarea',null,'fallback');text.id='plan-text';text.readOnly=true;text.hidden=true;text.setAttribute('aria-label','Date plan to copy');conclusion.append(feedback,text);}
 root.append(conclusion);
}
async function load(){
 $('start').disabled=true;$('load-error').hidden=true;$('kernel-status').textContent='Initializing kernel…';
 try{const loaded=await Promise.all(['config','restaurants','cafes','activities'].map(async name=>{const response=await fetch(`./data/${name}.json`);if(!response.ok)throw new Error('Fetch failed');return response.json();}));
 const c=loaded[0];if(!c || typeof c.notebookName!=='string' || !c.notebookName.trim() || typeof c.title!=='string' || !c.title.trim() || c.timezone!=='Asia/Ho_Chi_Minh' || typeof c.sampleData!=='boolean')throw new Error('Invalid config');config=c;data={restaurant:validateRecords(loaded[1]),cafe:validateRecords(loaded[2]),activity:validateRecords(loaded[3])};$('notebook-name').textContent=c.notebookName;document.title=c.notebookName;$('title').textContent=c.title;$('preview').hidden=!c.sampleData;buildCells();sync();$('start').disabled=false;
 }catch{$('load-error').hidden=false;$('kernel-status').textContent='Kernel could not start';announce('Could not load the notebook data. Try again.');}
}
$('start').addEventListener('click',()=>{state.started=true;$('postpone-note').hidden=true;sync();goTo($('heading-0'));});
$('postpone').addEventListener('click',()=>{$('postpone-note').hidden=false;$('return').focus();});$('return').addEventListener('click',()=>{$('postpone-note').hidden=true;$('start').focus();});
$('restart').addEventListener('click',()=>{if((progress()>0 || state.runningCell!==null) && !window.confirm('Restart the kernel? Your choices and itinerary will be cleared.'))return;cancel();state.started=false;keys.forEach(k=>state.selections[k]=null);invalidate(0);buildCells();sync();announce('Kernel restarted. All choices cleared.');$('start').focus();});$('retry').addEventListener('click',load);
// Revalidate the calendar if the page is left open across local midnight.
document.addEventListener('visibilitychange',()=>{if(!document.hidden && $('cell-3')){if(state.selections.date && !valid(3)){cancel();invalidate(3);}sync();}});
load();
