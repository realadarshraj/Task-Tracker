import { supabase, isSupabaseConfigured } from './supabase.js';

const $ = (selector, root = document) => root.querySelector(selector);
const todayISO = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
};
const fmtDate = (value) => new Date(`${value}T12:00:00`).toLocaleDateString(undefined, {
  weekday: 'long', year: 'numeric', month: 'long', day: 'numeric'
});
const fmtDuration = (seconds = 0) => {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  return `${h}h ${m}m`;
};
const escapeHTML = (s = '') => String(s).replace(/[&<>"']/g, c => ({
  '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'
}[c]));

let session = null;
let tasks = [];
let logs = [];
let activeTimer = null;
let selectedDate = todayISO();
let currentView = 'overview';
let theme = localStorage.getItem('dailytrack-theme') || 'dark';
let timerInterval = null;

function toast(message, type = 'info') {
  const node = $('#toast');
  if (!node) return;
  node.textContent = message;
  node.dataset.type = type;
  node.classList.add('show');
  setTimeout(() => node.classList.remove('show'), 2800);
}

function appShell() {
  $('#app').innerHTML = `
    <div class="app-shell">
      <aside class="sidebar">
        <a class="brand" href="#" aria-label="DailyTrack home"><span class="brand-mark">D</span><span>Daily<span class="brand-light">Track</span></span></a>
        <div class="sidebar-label">WORKSPACE</div>
        <nav class="nav-list">
          <button class="nav-link active" data-view="overview"><span>▦</span> Overview</button>
          <button class="nav-link" data-view="tasks"><span>✓</span> My Tasks</button>
          <button class="nav-link" data-view="calendar"><span>▦</span> Calendar</button>
          <button class="nav-link" data-view="analytics"><span>⌁</span> Analytics</button>
        </nav>
        <div class="sidebar-bottom">
          <div class="sidebar-label">PREFERENCES</div>
          <button class="nav-link" id="theme-toggle"><span>◐</span> Toggle appearance</button>
          <button class="nav-link" id="signout"><span>↪</span> Sign out</button>
          <div class="profile-mini"><div class="avatar">${escapeHTML((session.user.email || 'U')[0].toUpperCase())}</div><div class="profile-copy"><strong>${escapeHTML(session.user.email.split('@')[0])}</strong><small>Personal workspace</small></div></div>
        </div>
      </aside>
      <main class="main-area">
        <header class="topbar">
          <div><div class="eyebrow">YOUR PERSONAL WORKSPACE</div><h1 id="page-title">Overview</h1></div>
          <div class="topbar-actions"><span class="today-chip" id="today-chip"></span><button class="primary-btn" id="quick-add">＋ New task</button></div>
        </header>
        <section id="view-root" class="view-root"><div class="loading-line">Loading your workspace…</div></section>
      </main>
    </div>
    <div id="modal-root"></div><div id="toast" class="toast" role="status"></div>`;
  document.documentElement.dataset.theme = theme;
  $('#today-chip').textContent = new Date().toLocaleDateString(undefined, { month:'short', day:'numeric', year:'numeric' });
  document.querySelectorAll('[data-view]').forEach(btn => btn.addEventListener('click', () => navigate(btn.dataset.view)));
  $('#theme-toggle').addEventListener('click', toggleTheme);
  $('#signout').addEventListener('click', signOut);
  $('#quick-add').addEventListener('click', () => openTaskModal());
  navigate('overview');
}

function toggleTheme() {
  theme = theme === 'dark' ? 'light' : 'dark';
  localStorage.setItem('dailytrack-theme', theme);
  document.documentElement.dataset.theme = theme;
}

async function signOut() {
  if (supabase) await supabase.auth.signOut();
  session = null;
  renderAuth();
}

function navigate(view) {
  currentView = view;
  document.querySelectorAll('[data-view]').forEach(b => b.classList.toggle('active', b.dataset.view === view));
  $('#page-title').textContent = ({ overview:'Overview', tasks:'My Tasks', calendar:'Calendar', analytics:'Analytics' })[view];
  renderView();
}

async function loadData() {
  const [taskRes, logRes] = await Promise.all([
    supabase.from('tasks').select('*').order('created_at', { ascending:false }),
    supabase.from('time_logs').select('*').order('started_at', { ascending:false }).limit(500)
  ]);
  if (taskRes.error) throw taskRes.error;
  if (logRes.error) throw logRes.error;
  tasks = taskRes.data || [];
  logs = logRes.data || [];
  activeTimer = logs.find(log => !log.ended_at) || null;
}

function dateTasks(date) { return tasks.filter(t => t.due_date === date); }
function doneCount(items) { return items.filter(t => t.status === 'completed').length; }
function productivity(items) { return items.length ? Math.round(doneCount(items) / items.length * 100) : 0; }
function trackedSeconds(date) {
  return logs.filter(l => l.started_at.slice(0,10) === date).reduce((sum,l) => {
    const end = l.ended_at ? new Date(l.ended_at) : new Date();
    return sum + Math.max(0, Math.floor((end - new Date(l.started_at))/1000));
  }, 0);
}
function taskCard(task) {
  const isDone = task.status === 'completed';
  return `<article class="task-row ${isDone ? 'is-done' : ''}">
    <button class="check-btn ${isDone ? 'checked' : ''}" data-complete="${task.id}" aria-label="Toggle task completion">${isDone ? '✓' : ''}</button>
    <div class="task-main"><strong>${escapeHTML(task.title)}</strong><small>${escapeHTML(task.category || 'General')} · ${task.due_date || 'No date'}</small></div>
    <span class="priority priority-${escapeHTML(task.priority || 'medium')}">${escapeHTML(task.priority || 'medium')}</span>
    <button class="icon-btn" data-edit="${task.id}" aria-label="Edit task">···</button>
  </article>`;
}

function renderView() {
  const root = $('#view-root');
  if (!root) return;
  if (currentView === 'overview') root.innerHTML = renderOverview();
  if (currentView === 'tasks') root.innerHTML = renderTasks();
  if (currentView === 'calendar') root.innerHTML = renderCalendar();
  if (currentView === 'analytics') root.innerHTML = renderAnalytics();
  bindViewEvents();
}

function renderOverview() {
  const dayTasks = dateTasks(todayISO());
  const completed = doneCount(dayTasks);
  const pct = productivity(dayTasks);
  const recent = tasks.slice(0,5);
  const seconds = trackedSeconds(todayISO());
  return `
    <div class="welcome-row"><div><h2>Make today count<span class="accent">.</span></h2><p>${fmtDate(todayISO())} · Small steps, consistent progress.</p></div><div class="date-orb">✦</div></div>
    <div class="stats-grid">
      <div class="stat-card"><div class="stat-top"><span>Today's productivity</span><span class="stat-icon purple">↗</span></div><div class="stat-value">${pct}<small>%</small></div><div class="stat-foot">${completed} of ${dayTasks.length} tasks completed</div><div class="progress"><span style="width:${pct}%"></span></div></div>
      <div class="stat-card"><div class="stat-top"><span>Tasks completed</span><span class="stat-icon green">✓</span></div><div class="stat-value">${completed}<small>/${dayTasks.length}</small></div><div class="stat-foot">Tasks scheduled for today</div></div>
      <div class="stat-card"><div class="stat-top"><span>Time tracked today</span><span class="stat-icon orange">◷</span></div><div class="stat-value time-value">${fmtDuration(seconds)}</div><div class="stat-foot">Across all tracked sessions</div></div>
      <div class="stat-card"><div class="stat-top"><span>Open tasks</span><span class="stat-icon blue">○</span></div><div class="stat-value">${tasks.filter(t => t.status !== 'completed').length}</div><div class="stat-foot">Across your workspace</div></div>
    </div>
    <div class="content-grid">
      <section class="panel"><div class="panel-heading"><div><h3>Today's focus</h3><p>Your scheduled tasks</p></div><button class="text-btn" data-goto="tasks">View all →</button></div>
        ${dayTasks.length ? dayTasks.map(taskCard).join('') : `<div class="empty-state"><div class="empty-icon">✦</div><strong>No tasks planned for today</strong><p>Add a task and give your day some direction.</p><button class="primary-btn" id="empty-add">＋ Add a task</button></div>`}
      </section>
      <section class="panel"><div class="panel-heading"><div><h3>Focus timer</h3><p>Track time against a task</p></div><span class="live-dot">${activeTimer ? 'TIMER RUNNING' : 'READY'}</span></div>
        <div class="timer-display" id="timer-display">${activeTimer ? fmtDuration(Math.floor((Date.now()-new Date(activeTimer.started_at))/1000)) : '00h 00m'}</div>
        <div class="timer-task">${activeTimer ? `Tracking: ${escapeHTML(tasks.find(t=>t.id===activeTimer.task_id)?.title || 'Task')}` : 'Choose a task to start tracking'}</div>
        <div class="timer-controls">${activeTimer ? `<button class="primary-btn danger-btn" id="stop-timer">■ Stop timer</button>` : `<select id="timer-task" class="select-control"><option value="">Select a task</option>${tasks.filter(t=>t.status!=='completed').map(t=>`<option value="${t.id}">${escapeHTML(t.title)}</option>`).join('')}</select><button class="primary-btn" id="start-timer">▶ Start timer</button>`}</div>
        <div class="timer-note">Time is saved to your cloud workspace.</div>
      </section>
    </div>
    <section class="panel recent-panel"><div class="panel-heading"><div><h3>Recently created</h3><p>Your latest tasks</p></div><button class="text-btn" data-goto="tasks">Manage tasks →</button></div>
      ${recent.length ? recent.map(taskCard).join('') : `<div class="empty-inline">Your task list is empty. Create your first task.</div>`}
    </section>`;
}

function renderTasks() {
  const filtered = selectedDate === 'all' ? tasks : tasks.filter(t => t.due_date === selectedDate);
  return `<div class="section-intro"><div><h2>Task management</h2><p>Plan, prioritize and complete your work.</p></div><button class="primary-btn" id="tasks-add">＋ Create task</button></div>
    <div class="filter-bar"><button class="filter-pill ${selectedDate==='all'?'selected':''}" data-filter-date="all">All tasks (${tasks.length})</button><button class="filter-pill ${selectedDate===todayISO()?'selected':''}" data-filter-date="${todayISO()}">Today (${dateTasks(todayISO()).length})</button><button class="filter-pill ${selectedDate==='open'?'selected':''}" data-filter-date="open">Open (${tasks.filter(t=>t.status!=='completed').length})</button></div>
    <section class="panel task-list-panel">${filtered.length ? filtered.map(taskCard).join('') : `<div class="empty-state"><div class="empty-icon">✓</div><strong>No tasks found</strong><p>Create a task or choose another filter.</p></div>`}</section>`;
}

function renderCalendar() {
  const d = new Date(`${selectedDate === 'all' ? todayISO() : selectedDate}T12:00:00`);
  const year = d.getFullYear(), month = d.getMonth();
  const first = new Date(year,month,1).getDay(), count = new Date(year,month+1,0).getDate();
  const cells = Array.from({length:first},()=>'<div class="calendar-cell blank"></div>');
  for(let day=1;day<=count;day++){
    const date = `${year}-${String(month+1).padStart(2,'0')}-${String(day).padStart(2,'0')}`;
    const dayItems = dateTasks(date);
    cells.push(`<button class="calendar-cell ${date===todayISO()?'today':''} ${date===selectedDate?'chosen':''}" data-calendar-date="${date}"><span>${day}</span>${dayItems.length?`<i>${dayItems.length} task${dayItems.length===1?'':'s'}</i>`:''}</button>`);
  }
  const chosen = selectedDate === 'all' ? todayISO() : selectedDate;
  return `<div class="section-intro"><div><h2>Calendar</h2><p>See how your work is distributed across the month.</p></div><input type="month" id="month-picker" class="select-control" value="${year}-${String(month+1).padStart(2,'0')}"></div>
    <section class="panel calendar-panel"><div class="calendar-title">${d.toLocaleDateString(undefined,{month:'long',year:'numeric'})}</div><div class="calendar-grid weekday-grid">${['Sun','Mon','Tue','Wed','Thu','Fri','Sat'].map(x=>`<span>${x}</span>`).join('')}</div><div class="calendar-grid">${cells.join('')}</div></section>
    <section class="panel"><div class="panel-heading"><div><h3>${fmtDate(chosen)}</h3><p>${dateTasks(chosen).length} scheduled tasks</p></div><button class="primary-btn" id="calendar-add">＋ Add task</button></div>${dateTasks(chosen).length?dateTasks(chosen).map(taskCard).join(''):'<div class="empty-inline">No tasks scheduled for this date.</div>'}</section>`;
}

function renderAnalytics() {
  const total = tasks.length, done = doneCount(tasks), pct = productivity(tasks);
  const totalSeconds = logs.reduce((sum,l)=>sum+Math.max(0,Math.floor(((l.ended_at?new Date(l.ended_at):new Date())-new Date(l.started_at))/1000)),0);
  const last7 = Array.from({length:7},(_,i)=>{const d=new Date();d.setDate(d.getDate()-6+i);const iso=`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;return {label:d.toLocaleDateString(undefined,{weekday:'short'}),value:productivity(dateTasks(iso)),count:dateTasks(iso).length};});
  return `<div class="section-intro"><div><h2>Your performance</h2><p>Understand your consistency and time investment.</p></div><span class="range-chip">ALL TIME + LAST 7 DAYS</span></div>
    <div class="stats-grid analytics-stats"><div class="stat-card"><div class="stat-top"><span>Overall completion</span><span class="stat-icon purple">↗</span></div><div class="stat-value">${pct}<small>%</small></div><div class="stat-foot">${done} completed out of ${total} tasks</div></div><div class="stat-card"><div class="stat-top"><span>Total tracked time</span><span class="stat-icon orange">◷</span></div><div class="stat-value time-value">${fmtDuration(totalSeconds)}</div><div class="stat-foot">${logs.length} time sessions</div></div><div class="stat-card"><div class="stat-top"><span>Pending tasks</span><span class="stat-icon blue">○</span></div><div class="stat-value">${total-done}</div><div class="stat-foot">Still in your task list</div></div></div>
    <section class="panel chart-panel"><div class="panel-heading"><div><h3>Daily productivity</h3><p>Task completion rate over the last 7 days</p></div></div><div class="bar-chart">${last7.map(day=>`<div class="bar-column"><div class="bar-value">${day.count?day.value+'%':'—'}</div><div class="bar-track"><div class="bar-fill" style="height:${day.value}%"></div></div><span>${day.label}</span></div>`).join('')}</div></section>
    <p class="disclaimer">Productivity is calculated as completed tasks ÷ scheduled tasks. Days without scheduled tasks are excluded from averages. Time totals use recorded time sessions.</p>`;
}

function bindViewEvents() {
  document.querySelectorAll('[data-complete]').forEach(b=>b.addEventListener('click',()=>toggleTask(b.dataset.complete)));
  document.querySelectorAll('[data-edit]').forEach(b=>b.addEventListener('click',()=>openTaskModal(b.dataset.edit)));
  document.querySelectorAll('[data-goto]').forEach(b=>b.addEventListener('click',()=>navigate(b.dataset.goto)));
  $('#empty-add')?.addEventListener('click',()=>openTaskModal(todayISO()));
  $('#tasks-add')?.addEventListener('click',()=>openTaskModal());
  $('#calendar-add')?.addEventListener('click',()=>openTaskModal(selectedDate));
  document.querySelectorAll('[data-filter-date]').forEach(b=>b.addEventListener('click',()=>{selectedDate=b.dataset.filterDate;renderView();}));
  document.querySelectorAll('[data-calendar-date]').forEach(b=>b.addEventListener('click',()=>{selectedDate=b.dataset.calendarDate;renderView();}));
  $('#month-picker')?.addEventListener('change',e=>{selectedDate=`${e.target.value}-01`;renderView();});
  $('#start-timer')?.addEventListener('click',startTimer);
  $('#stop-timer')?.addEventListener('click',stopTimer);
}

function openTaskModal(prefillDate = '', taskId = null) {
  const task = taskId ? tasks.find(t=>t.id===taskId) : null;
  $('#modal-root').innerHTML = `<div class="modal-backdrop" id="modal-backdrop"><form class="modal-card" id="task-form"><div class="modal-heading"><div><div class="eyebrow">TASK DETAILS</div><h2>${task?'Edit task':'Create a task'}</h2></div><button type="button" class="icon-btn" id="close-modal">✕</button></div>
    <label>Task title<input name="title" maxlength="180" required placeholder="e.g. Complete database assignment" value="${escapeHTML(task?.title||'')}"></label>
    <label>Description<textarea name="description" rows="3" placeholder="Add some details…">${escapeHTML(task?.description||'')}</textarea></label>
    <div class="form-row"><label>Due date<input name="due_date" type="date" value="${task?.due_date||prefillDate||todayISO()}" required></label><label>Priority<select name="priority"><option ${task?.priority==='low'?'selected':''} value="low">Low</option><option ${!task||task.priority==='medium'?'selected':''} value="medium">Medium</option><option ${task?.priority==='high'?'selected':''} value="high">High</option></select></label></div>
    <label>Category<input name="category" maxlength="60" placeholder="Study, Work, Personal…" value="${escapeHTML(task?.category||'General')}"></label>
    <div class="modal-actions">${task?'<button type="button" class="delete-btn" id="delete-task">Delete task</button>':''}<button type="button" class="secondary-btn" id="cancel-modal">Cancel</button><button class="primary-btn" type="submit">${task?'Save changes':'Create task'}</button></div>
    <p class="form-error" id="form-error"></p></form></div>`;
  $('#close-modal').addEventListener('click',closeModal);
  $('#cancel-modal').addEventListener('click',closeModal);
  $('#modal-backdrop').addEventListener('click',e=>{if(e.target.id==='modal-backdrop')closeModal();});
  $('#task-form').addEventListener('submit',e=>saveTask(e,task));
  $('#delete-task')?.addEventListener('click',()=>deleteTask(task.id));
}

function closeModal(){ $('#modal-root').innerHTML=''; }

async function saveTask(event, existing) {
  event.preventDefault();
  const form = new FormData(event.currentTarget);
  const payload = {
    user_id: session.user.id,
    title: String(form.get('title')).trim(),
    description: String(form.get('description')||'').trim(),
    due_date: form.get('due_date'),
    priority: form.get('priority'),
    category: String(form.get('category')||'General').trim() || 'General'
  };
  if (!payload.title) return;
  const result = existing
    ? await supabase.from('tasks').update(payload).eq('id',existing.id).select().single()
    : await supabase.from('tasks').insert(payload).select().single();
  if(result.error){ $('#form-error').textContent=result.error.message; return; }
  closeModal(); await refreshData(); toast(existing?'Task updated':'Task created','success');
}

async function deleteTask(id) {
  if(!confirm('Delete this task permanently?')) return;
  const {error}=await supabase.from('tasks').delete().eq('id',id);
  if(error){toast(error.message,'error');return;}
  closeModal(); await refreshData(); toast('Task deleted','success');
}

async function toggleTask(id) {
  const task=tasks.find(t=>t.id===id); if(!task)return;
  const status=task.status==='completed'?'pending':'completed';
  const {error}=await supabase.from('tasks').update({status,completed_at:status==='completed'?new Date().toISOString():null}).eq('id',id);
  if(error){toast(error.message,'error');return;}
  await refreshData();
}

async function startTimer() {
  const taskId=$('#timer-task')?.value;
  if(!taskId){toast('Select a task first','error');return;}
  if(activeTimer){toast('A timer is already running','error');return;}
  const {data,error}=await supabase.from('time_logs').insert({user_id:session.user.id,task_id:taskId,started_at:new Date().toISOString()}).select().single();
  if(error){toast(error.message,'error');return;}
  await refreshData(); toast('Timer started','success');
}

async function stopTimer() {
  if(!activeTimer)return;
  const {error}=await supabase.from('time_logs').update({ended_at:new Date().toISOString()}).eq('id',activeTimer.id);
  if(error){toast(error.message,'error');return;}
  await refreshData(); toast('Time session saved','success');
}

async function refreshData() {
  try { await loadData(); renderView(); }
  catch(error){toast(error.message,'error');}
}

function renderAuth() {
  document.documentElement.dataset.theme=theme;
  $('#app').innerHTML=`<main class="auth-layout"><section class="auth-brand"><a class="brand" href="#"><span class="brand-mark">D</span><span>Daily<span class="brand-light">Track</span></span></a><div class="auth-hero"><div class="eyebrow">YOUR TIME. YOUR FOCUS. YOUR GROWTH.</div><h1>Make every day<br> <span class="accent">count.</span></h1><p>A calm, clear space to plan your work, track your time and understand your progress.</p><div class="auth-proof"><span>✓ Tasks that stay organized</span><span>✓ Time you can account for</span><span>✓ Progress you can measure</span></div></div><div class="auth-footer">DAILYTRACK · PERSONAL PRODUCTIVITY</div></section>
  <section class="auth-form-side"><form class="auth-card" id="auth-form"><div class="auth-mobile-brand"><span class="brand-mark">D</span> DailyTrack</div><div class="eyebrow">WELCOME TO DAILYTRACK</div><h2 id="auth-title">Sign in to your workspace</h2><p id="auth-subtitle">Pick up where you left off.</p><label>Email address<input name="email" type="email" autocomplete="email" placeholder="you@example.com" required></label><label>Password<input name="password" type="password" minlength="6" autocomplete="current-password" placeholder="At least 6 characters" required></label><button class="primary-btn auth-submit" type="submit" id="auth-submit">Sign in</button><p class="auth-error" id="auth-error"></p><p class="auth-switch"><span id="auth-switch-text">New to DailyTrack?</span> <button type="button" id="auth-switch">Create an account</button></p></form></section></main><div id="toast" class="toast"></div>`;
  let mode='login';
  $('#auth-switch').addEventListener('click',()=>{mode=mode==='login'?'signup':'login';$('#auth-title').textContent=mode==='login'?'Sign in to your workspace':'Create your account';$('#auth-subtitle').textContent=mode==='login'?'Pick up where you left off.':'Start building a more intentional day.';$('#auth-submit').textContent=mode==='login'?'Sign in':'Create account';$('#auth-switch-text').textContent=mode==='login'?'New to DailyTrack?':'Already have an account?';$('#auth-switch').textContent=mode==='login'?'Create an account':'Sign in';$('#auth-error').textContent='';});
  $('#auth-form').addEventListener('submit',async e=>{e.preventDefault();const fd=new FormData(e.currentTarget);const email=fd.get('email'),password=fd.get('password');$('#auth-submit').disabled=true;$('#auth-submit').textContent='Please wait…';
    const result=mode==='login'?await supabase.auth.signInWithPassword({email,password}):await supabase.auth.signUp({email,password});
    $('#auth-submit').disabled=false;$('#auth-submit').textContent=mode==='login'?'Sign in':'Create account';
    if(result.error){$('#auth-error').textContent=result.error.message;return;}
    if(mode==='signup'&&!result.data.session){$('#auth-error').textContent='Account created. Check your email to confirm your address, then sign in.';return;}
    session=result.data.session; await bootWorkspace();
  });
}

async function bootWorkspace() {
  try { await loadData(); appShell(); }
  catch(error) { $('#app').innerHTML=`<div class="setup-error"><h2>Could not load your workspace</h2><p>${escapeHTML(error.message)}</p><p>Check that you ran the Supabase SQL setup and configured your environment variables.</p><button class="primary-btn" id="retry">Retry</button><button class="secondary-btn" id="setup-signout">Sign out</button></div>`;$('#retry').onclick=bootWorkspace;$('#setup-signout').onclick=signOut; }
}

export async function renderApp() {
  if(!isSupabaseConfigured){renderSetup();return;}
  const {data:{session:current}}=await supabase.auth.getSession();
  session=current;
  if(session) await bootWorkspace(); else renderAuth();
  supabase.auth.onAuthStateChange((_event,newSession)=>{session=newSession;if(!session)renderAuth();});
  if(timerInterval)clearInterval(timerInterval);
  timerInterval=setInterval(()=>{const display=$('#timer-display');if(display&&activeTimer)display.textContent=fmtDuration(Math.floor((Date.now()-new Date(activeTimer.started_at))/1000));},1000);
}

function renderSetup(){
  $('#app').innerHTML=`<main class="setup-screen"><div class="setup-card"><span class="brand-mark">D</span><div class="eyebrow">INITIAL SETUP</div><h1>Connect your workspace</h1><p>DailyTrack needs your Supabase project credentials before it can save accounts, tasks and time logs.</p><ol><li>Create a Supabase project.</li><li>Copy your Project URL and publishable/anon key.</li><li>Copy <code>.env.example</code> to <code>.env</code> and fill in both values.</li><li>Run the SQL script in <code>supabase/schema.sql</code>.</li><li>Restart the development server.</li></ol><div class="setup-callout">No secret service-role key belongs in this frontend. Keep database access protected with Row Level Security.</div><a class="primary-btn link-button" href="https://supabase.com/dashboard" target="_blank" rel="noreferrer">Open Supabase dashboard ↗</a></div></main>`;
}
