import { initializeApp } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js";
import { getAuth, signInWithEmailAndPassword, signOut, onAuthStateChanged } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js";
import { getFirestore, doc, getDoc, setDoc, serverTimestamp } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";
import { courseData } from "./content.js";

const $ = id => document.getElementById(id);

const firebaseConfig = {
  apiKey: "AIzaSyCOlt2USTexZl1IJSYZreZ61npgdGEOpNk",
  authDomain: "ingles-2905b.firebaseapp.com",
  projectId: "ingles-2905b",
  storageBucket: "ingles-2905b.firebasestorage.app",
  messagingSenderId: "121961633395",
  appId: "1:121961633395:web:88a89e3e3c6bd185d0fc06",
  measurementId: "G-G992ZDLH12"
};

let auth, db, currentUser = null;
let progress = { completed: [], writing: {}, scores: {}, currentLevel: "B1" };
let selectedLevel = "B1", selectedUnit = 0, activeLesson = null;
let activityAnswers = {};

function showView(id) {
  ["welcome-view", "academy-view", "course-view"].forEach(v => $(v)?.classList.toggle("hidden", v !== id));
  window.scrollTo({ top: 0, behavior: "smooth" });
}

function getCourseStats(level) {
  const units = level ? courseData[level].units : Object.values(courseData).flatMap(data => data.units);
  const total = units.reduce((sum, unit) => sum + unit.lessons.length, 0);
  const done = units.reduce((sum, unit) => sum + unit.lessons.filter(lesson => progress.completed.includes(lesson.id)).length, 0);
  return { total, done, percent: total ? Math.round(done / total * 100) : 0 };
}

function renderDashboard() {
  const level = progress.currentLevel === "B2" ? "B2" : "B1";
  const data = courseData[level];
  const stats = getCourseStats(level);
  const allUnits = data.units;
  const next = allUnits.flatMap((unit, unitIndex) => unit.lessons.map((lesson, lessonIndex) => ({unit, unitIndex, lesson, lessonIndex})))
    .find(item => !progress.completed.includes(item.lesson.id));
  const finishedUnits = allUnits.filter(unit => unit.lessons.every(lesson => progress.completed.includes(lesson.id))).length;
  $("home-current-level").textContent = level;
  $("home-level-progress").textContent = stats.percent + "%";
  $("home-level-progress-bar").style.width = stats.percent + "%";
  $("home-lessons-done").textContent = stats.done;
  $("home-lessons-total").textContent = "de " + stats.total + " lecciones";
  $("home-units-done").textContent = finishedUnits + "/12";
  $("home-next-title").textContent = next ? next.lesson.title : "¡Has completado este nivel!";
  $("home-next-description").textContent = next ? next.unit.title.replace(/^Unit\\s*\\d+\\s*:\\s*/i,"") + " · " + (next.lesson.skill || "Practice") + " · " + (next.lesson.duration || 10) + " min" : "Puedes repasar tus lecciones o explorar el otro nivel.";
  $("home-next-number").textContent = next ? String(next.unitIndex + 1).padStart(2,"0") : "✓";
  document.querySelectorAll(".home-level").forEach(button => button.classList.toggle("active", button.dataset.level === level));
  ["B1","B2"].forEach(l => {
    const s = getCourseStats(l);
    const el = $("home-" + l.toLowerCase() + "-progress");
    if (el) el.style.width = s.percent + "%";
  });
  $("continue-learning").dataset.level = level;
  $("continue-learning").dataset.unit = next ? next.unitIndex : 0;
  $("continue-learning").dataset.lesson = next ? next.lessonIndex : 0;
}
function updateProgress() {
  const stats = getCourseStats();
  if ($("progress-count")) $("progress-count").textContent = stats.done;
  if ($("progress-summary")) $("progress-summary").textContent = `${stats.done} de ${stats.total} lecciones completadas · ${stats.percent}% del recorrido.`;
  if ($("academy-view")) renderDashboard();
}

function showLoginDialog(message = "") {
  const d = $("auth-dialog"); if (!d) return;
  $("auth-message").textContent = message;
  if (!d.open) d.showModal();
}

function requireLogin() {
  if (currentUser) return true;
  showLoginDialog("Inicia sesión para acceder a la academia."); return false;
}

async function loadProgress() {
  if (!currentUser || !db) return;
  const user = currentUser;
  try {
    const snap = await getDoc(doc(db, "users", user.uid, "private", "progress"));
    if (!currentUser || currentUser.uid !== user.uid) return;
    const data = snap.exists() ? snap.data() : {};
    progress = { ...data, completed: Array.isArray(data.completed) ? data.completed : [], writing: data.writing || {}, scores: data.scores || {}, currentLevel: data.currentLevel === "B2" ? "B2" : "B1" };
    updateProgress();
    if (!$("course-view").classList.contains("hidden")) { renderUnits(); renderLessons(); }
  } catch (e) { console.error(e); alert("No se pudo cargar tu progreso de Firebase. Comprueba las reglas de Firestore."); }
}

async function persistProgress() {
  if (!requireLogin()) return false;
  const user = currentUser;
  try {
    await setDoc(doc(db, "users", user.uid, "private", "progress"), {
      completed: progress.completed,
      writing: progress.writing,
      scores: progress.scores || {},
      currentLevel: progress.currentLevel || "B1",
      updatedAt: serverTimestamp()
    }, { merge: true });
    return currentUser?.uid === user.uid;
  } catch (e) { console.error("Error guardando progreso", e); alert("No se pudo guardar en Firebase. Tu actividad no se ha marcado como completada."); return false; }
}

async function completeLesson(id) {
  if (!progress.completed.includes(id)) progress.completed.push(id);
  if (!(await persistProgress())) { progress.completed = progress.completed.filter(x => x !== id); return; }
  updateProgress(); renderUnits(); renderLessons();
  $("lesson-detail").classList.add("hidden"); $("lesson-list").classList.remove("hidden"); $("course-view").classList.remove("is-learning"); window.scrollTo({top:0,behavior:"smooth"});
}

function openLevel(level) {
  if (!requireLogin()) return;
  selectedLevel = level; progress.currentLevel = level; selectedUnit = 0; activeLesson = null;
  const data = courseData[level], stats = getCourseStats(level);
  $("course-title").textContent = `${level} · ${data.subtitle}`;
  $("course-description").textContent = data.description;
  $("course-eyebrow").textContent = `YOUR ${level} LEARNING PATH`;
  $("lesson-detail").classList.add("hidden");
  renderUnits(); renderLessons(); showView("course-view");
}

function renderUnits() {
  const units = courseData[selectedLevel].units;
  const stats = getCourseStats(selectedLevel);
  $("unit-list").innerHTML = `
    <div class="path-overview">
      <div class="path-overview-row"><span>PROGRESO DEL NIVEL</span><strong>${stats.percent}%</strong></div>
      <div class="path-progress-track"><span style="width:${stats.percent}%"></span></div>
      <small>${stats.done} de ${stats.total} lecciones completadas</small>
    </div>
    <div class="unit-path-list">${units.map((unit,i)=>{
      const done = unit.lessons.filter(lesson=>progress.completed.includes(lesson.id)).length;
      const total = unit.lessons.length, complete = total>0 && done===total, started = done>0;
      const status = complete ? "Completada" : started ? "En curso" : "Disponible";
      return `<button class="unit-button ${i===selectedUnit?'active':''} ${complete?'is-complete':''}" data-unit="${i}" aria-current="${i===selectedUnit?'step':'false'}">
        <span class="unit-node">${complete?'✓':String(i+1).padStart(2,'0')}</span>
        <span class="unit-button-copy"><strong>${unit.title.replace(/^Unit\s*\d+\s*:\s*/i,'')}</strong><small>${done}/${total} lecciones · ${status}</small><span class="unit-mini-track"><i style="width:${total?done/total*100:0}%"></i></span></span>
        <span class="unit-chevron">›</span>
      </button>`;
    }).join("")}</div>`;
  $("unit-list").querySelectorAll("[data-unit]").forEach(button=>button.addEventListener("click",()=>{
    selectedUnit=Number(button.dataset.unit); activeLesson=null;
    renderUnits(); renderLessons(); $("lesson-detail").classList.add("hidden");
  }));
}

function renderLessons() {
  const units = courseData[selectedLevel].units;
  const allLessons = units.flatMap((unit, unitIndex) => unit.lessons.map((lesson, lessonIndex) => ({unit, unitIndex, lesson, lessonIndex})));
  const stats = getCourseStats(selectedLevel);
  const nextIndex = allLessons.findIndex(item => !progress.completed.includes(item.lesson.id));
  $("lesson-list").innerHTML =
    '<div class="journey-topline"><div><span class="section-kicker">TU CAMINO · ' + selectedLevel + '</span><h3>Un paso cada día</h3><p>Completa una lección para desbloquear la siguiente.</p></div><div class="journey-total"><strong>' + stats.done + ' / ' + stats.total + '</strong><small>pasos completados</small></div></div>' +
    '<div class="journey-progress"><span style="width:' + stats.percent + '%"></span></div>' +
    '<div class="duo-path">' + units.map((unit, unitIndex) => {
      const unitDone = unit.lessons.filter(lesson => progress.completed.includes(lesson.id)).length;
      const unitComplete = unitDone === unit.lessons.length;
      return '<section class="duo-unit"><div class="duo-unit-heading"><span class="duo-unit-number">' + (unitComplete ? '✓' : String(unitIndex + 1).padStart(2,'0')) + '</span><div><small>UNIDAD ' + (unitIndex + 1) + '</small><h4>' + unit.title.replace(/^Unit\s*\d+\s*:\s*/i,'') + '</h4></div><span class="duo-unit-count">' + unitDone + '/' + unit.lessons.length + '</span></div><div class="duo-nodes">' +
        unit.lessons.map((lesson, lessonIndex) => {
          const globalIndex = allLessons.findIndex(item => item.lesson.id === lesson.id);
          const done = progress.completed.includes(lesson.id);
          const locked = !done && globalIndex > nextIndex;
          const current = globalIndex === nextIndex;
          const score = progress.scores?.[lesson.id];
          const icon = done ? '✓' : lesson.type === 'listening' ? '♫' : lesson.type === 'reading' ? '▤' : lesson.type === 'vocabulary' ? 'Aa' : lesson.type === 'writing' ? '✎' : lesson.type === 'speaking' ? '◖' : '✦';
          const state = done ? 'Completada' : current ? 'SIGUIENTE LECCIÓN' : 'Bloqueada';
          const extra = score ? ' · Mejor nota ' + (Number(score.bestPercent)||0) + '%' : '';
          return '<div class="duo-node-row ' + (current ? 'is-current ' : '') + (done ? 'is-complete ' : '') + (locked ? 'is-locked' : '') + '"><button class="duo-node" data-unit="' + unitIndex + '" data-lesson="' + lessonIndex + '" ' + (locked ? 'disabled' : '') + '>' + icon + '</button><button class="duo-node-label" data-unit="' + unitIndex + '" data-lesson="' + lessonIndex + '" ' + (locked ? 'disabled' : '') + '><strong>' + lesson.title + '</strong><small>' + state + ' · ' + (lesson.duration || 10) + ' min' + extra + '</small></button>' + (current ? '<span class="duo-start-tag">EMPEZAR</span>' : '') + '</div>';
        }).join('') + '</div></section>';
    }).join('') + '</div>';
  $("lesson-list").querySelectorAll('[data-lesson]').forEach(button => button.addEventListener('click', () => {
    if (button.disabled) return;
    selectedUnit = Number(button.dataset.unit);
    renderLesson(courseData[selectedLevel].units[selectedUnit].lessons[Number(button.dataset.lesson)]);
  }));
}
function speak(text) {
  if (!('speechSynthesis' in window)) { alert("Tu navegador no admite reproducción de voz."); return; }
  speechSynthesis.cancel(); const u=new SpeechSynthesisUtterance(text);u.lang="en-GB";u.rate=0.88;speechSynthesis.speak(u);
}

// Lee un guion. Si tiene líneas con formato "Nombre: texto", usa un tono distinto para cada interlocutor.
// Es la voz sintética del navegador, no una grabación humana.
function speakScript(text) {
  if (!('speechSynthesis' in window)) { alert("Tu navegador no admite reproducción de voz."); return; }
  speechSynthesis.cancel();
  const speakers = [];
  String(text).split("\n").map(s => s.trim()).filter(Boolean).forEach(line => {
    const m = line.match(/^([A-Z][A-Za-z ]{0,20}):\s*(.+)$/);
    let idx = 0;
    if (m) { idx = speakers.indexOf(m[1]); if (idx < 0) { speakers.push(m[1]); idx = speakers.length - 1; } }
    const u = new SpeechSynthesisUtterance(m ? m[2] : line);
    u.lang = "en-GB"; u.rate = 0.88; u.pitch = [1, 1.25, 0.8][idx % 3];
    speechSynthesis.speak(u);
  });
}

function formatText(s) {
  return String(s).split(/\n\s*\n/).map(p => `<p>${p.replace(/\n/g, "<br>")}</p>`).join("");
}

// Clave con la que se guarda cada texto del alumno en progress.writing.
// La primera tarea conserva el id de la lección (compatibilidad con datos anteriores).
function itemKey(lesson, k, prefix) {
  return k === 0 ? lesson.id : `${lesson.id}-${prefix}${k + 1}`;
}

function renderQuestionGroup(qs, g) {
  return `<section class="activity-questions"><h4>Practice</h4>${qs.map((q,i)=>`<div class="exam-question"><p><strong>${i+1}. ${q.q}</strong></p>${q.options.map((o,j)=>`<label><input type="radio" name="g${g}-q${i}" value="${j}"> ${o}</label>`).join('')}<p id="feedback-${g}-${i}" class="feedback"></p></div>`).join('')}<button class="button primary" data-check="${g}">Comprobar respuestas</button><p id="score-${g}" class="feedback"></p></section>`;
}

function renderPairs(pairs) {
  return pairs.map(x => `<div class="vocab"><b>${x[0]}</b> — ${x[1]}</div>`).join("");
}

function renderLesson(lesson) {
  activeLesson=lesson;activityAnswers={};
  const d=$("lesson-detail");d.classList.remove("hidden"); $("lesson-list").classList.add("hidden"); $("course-view").classList.add("is-learning");
  const groups=[]; // { qs, transcriptId }
  const groupResults = {};
  let scoreCycleSaved = false;
  const previousScore = progress.scores?.[lesson.id];
  const addGroup=(qs,hasTranscript)=>{const g=groups.length;groups.push({qs,hasTranscript});return renderQuestionGroup(qs,g);};
  let body=`<button id="back-to-path" class="path-back">← VOLVER A MI CAMINO</button><div class="lesson-session-heading"><span class="lesson-session-kicker">${selectedLevel} · ${lesson.skill} · ${lesson.duration || 10} MIN</span><h3>${lesson.title}</h3><p>${lesson.intro||''}</p></div>`;
  if(previousScore) body+=`<div class="lesson-score-summary"><strong>Tu mejor resultado: ${Number(previousScore.bestPercent)||0}%</strong><span>${Number(previousScore.attempts)||0} intento(s) corregido(s)</span></div>`;
  if(lesson.rule) body+=`<div class="lesson-rule"><h4>Key language</h4><p>${lesson.rule}</p></div>`;
  if(lesson.examples) body+=`<h4>Examples</h4>${lesson.examples.map(x=>`<p><strong>${x[0]}:</strong> ${x[1]}</p>`).join('')}`;
  if(lesson.vocab) body+=`<h4>Useful vocabulary</h4>${renderPairs(lesson.vocab)}`;
  if(lesson.passage) body+=`<div class="reading-text"><h4>Read the text</h4><p>${lesson.passage}</p></div>`;
  if(lesson.audio) body+=`<div class="listening-box"><h4>Listening</h4><p>Listen to the recording and answer the questions.</p><p class="exam-note">Voz sintética de tu navegador (no es una grabación humana).</p><button id="play-activity-audio" class="button outline">▶ Listen</button></div>`;
  if(lesson.prompt) body+=`<div class="writing-task"><h4>Your task</h4><p>${lesson.prompt}</p>${lesson.wordCount?`<p><strong>Suggested length:</strong> ${lesson.wordCount}</p>`:''}<textarea id="activity-response" rows="8" placeholder="Write your answer here...">${escapeHtml(progress.writing[lesson.id]||'')}</textarea><button id="save-writing" class="button outline">Save my work</button></div>`;
  if(lesson.checklist) body+=`<h4>Checklist</h4><ul>${lesson.checklist.map(x=>`<li>${x}</li>`).join('')}</ul>`;

  // --- Contenido ampliado: varios textos, audios, tareas o situaciones dentro de una misma lección ---
  if(lesson.texts) lesson.texts.forEach((t,k)=>{
    body+=`<div class="reading-text"><h4>Text ${k+1}: ${t.title}</h4>${formatText(t.passage)}</div>`+addGroup(t.questions,false);
  });
  if(lesson.tracks) lesson.tracks.forEach((t,k)=>{
    const g=groups.length;
    body+=`<div class="listening-box"><h4>Audio ${k+1}: ${t.title}</h4><p class="exam-note">Voz sintética de tu navegador (no es una grabación humana). Puedes escucharlo las veces que quieras.</p><button class="button outline" data-play-track="${k}">▶ Listen</button></div>`
      +addGroup(t.questions,true)
      +`<div id="transcript-${g}" class="reading-text hidden"><h4>Transcript</h4>${formatText(t.transcript)}</div>`;
  });
  if(lesson.tasks){
    body+=`<p class="exam-note">Estas tareas no reciben nota automática. Compara tu texto con el ejemplo y la rúbrica.</p>`;
    lesson.tasks.forEach((t,k)=>{
      body+=`<div class="writing-task"><h4>Task ${k+1}: ${t.title}</h4><p>${t.prompt}</p><p><strong>Suggested length:</strong> ${t.wordCount}</p>${t.tips?`<ul>${t.tips.map(x=>`<li>${x}</li>`).join('')}</ul>`:''}<textarea id="task-response-${k}" rows="9" placeholder="Write your answer here...">${escapeHtml(progress.writing[itemKey(lesson,k,'t')]||'')}</textarea><button class="button outline" data-save-task="${k}">Save my work</button><details><summary>Model answer</summary>${formatText(t.modelAnswer)}</details></div>`;
    });
    if(lesson.rubric) body+=`<details class="writing-task"><summary>Assessment rubric (B1)</summary>${renderPairs(lesson.rubric)}</details>`;
  }
  if(lesson.situations){
    body+=`<p class="exam-note">La aplicación no evalúa la expresión oral. Prepara tus notas, habla en voz alta (puedes grabarte con el móvil) y compara con el ejemplo y los criterios.</p>`;
    lesson.situations.forEach((s,k)=>{
      body+=`<div class="writing-task"><h4>Situation ${k+1}: ${s.title}</h4><p>${s.prompt}</p><h4>Useful phrases</h4><ul>${s.usefulPhrases.map(x=>`<li>${x}</li>`).join('')}</ul><label for="speaking-notes-${k}">Notas para preparar tu intervención</label><textarea id="speaking-notes-${k}" rows="5" placeholder="Write your notes here...">${escapeHtml(progress.writing[itemKey(lesson,k,'s')]||'')}</textarea><button class="button outline" data-save-notes="${k}">Save my notes</button><details><summary>Model answer</summary>${formatText(s.modelAnswer)}<button class="button outline" data-play-model="${k}">🔊 Listen to the model (synthetic voice)</button></details></div>`;
    });
    if(lesson.criteria) body+=`<details class="writing-task"><summary>Assessment criteria (B1)</summary>${renderPairs(lesson.criteria)}</details>`;
  }

  if(lesson.questions?.length) body+=addGroup(lesson.questions,false);
  if(groups.length) body+=`<div class="activity-progress" id="activity-progress"><strong>Práctica pendiente</strong><span>Corrige todos los bloques de preguntas. Necesitas al menos un 70% para completar esta lección.</span></div>`;
  body+=`<button id="complete-lesson" class="button primary">Mark activity as completed ✓</button><p id="activity-status" class="feedback"></p>`;
  d.innerHTML=body;

  $("back-to-path")?.addEventListener("click",()=>{ $("lesson-detail").classList.add("hidden"); $("lesson-list").classList.remove("hidden"); $("course-view").classList.remove("is-learning"); window.scrollTo({top:0,behavior:"smooth"}); });
  $("play-activity-audio")?.addEventListener("click",()=>speak(lesson.audio));
  d.querySelectorAll("[data-play-track]").forEach(b=>b.addEventListener("click",()=>speakScript(lesson.tracks[Number(b.dataset.playTrack)].transcript)));
  d.querySelectorAll("[data-play-model]").forEach(b=>b.addEventListener("click",()=>speakScript(lesson.situations[Number(b.dataset.playModel)].modelAnswer)));

  d.querySelectorAll("[data-check]").forEach(b=>b.addEventListener("click",async()=>{
    const g=Number(b.dataset.check),qs=groups[g].qs;let score=0,unanswered=0;
    qs.forEach((q,i)=>{
      const selected=d.querySelector('input[name="g'+g+'-q'+i+'"]:checked');
      const f=$("feedback-"+g+"-"+i);
      if(!selected){unanswered++;f.textContent="Selecciona una respuesta antes de corregir.";f.style.color="#b27636";return;}
      const ok=Number(selected.value)===q.answer;if(ok)score++;
      f.textContent=ok?"Correcto. "+q.explanation:'Revisa: la respuesta correcta es "'+q.options[q.answer]+'". '+q.explanation;
      f.style.color=ok?'#23856d':'#b34d4d';
    });
    if(unanswered){$("score-"+g).textContent="Te faltan "+unanswered+" respuesta(s). Completa el bloque para ver tu resultado.";return;}
    groupResults[g]={score,total:qs.length};
    scoreCycleSaved=false;
    $("score-"+g).textContent="Puntuación: "+score+"/"+qs.length+" ("+Math.round(score/qs.length*100)+"%).";
    if(groups[g].hasTranscript) $("transcript-"+g)?.classList.remove("hidden");
    const checked=Object.keys(groupResults).length;
    const totalQuestions=groups.reduce((sum,group)=>sum+group.qs.length,0);
    const correctAnswers=Object.values(groupResults).reduce((sum,result)=>sum+result.score,0);
    const answeredQuestions=Object.values(groupResults).reduce((sum,result)=>sum+result.total,0);
    const percent=answeredQuestions?Math.round(correctAnswers/answeredQuestions*100):0;
    $("activity-progress").innerHTML="<strong>"+checked+"/"+groups.length+" bloques corregidos · "+percent+"%</strong><span>"+(checked===groups.length?(percent>=70?"¡Buen trabajo! Ya puedes completar la lección.":"Necesitas al menos un 70%. Repite los bloques que quieras mejorar."):"Sigue con los demás bloques. Necesitas al menos un 70% en el conjunto.")+"</span>";
    if(checked===groups.length&&!scoreCycleSaved){
      const previous=progress.scores?.[lesson.id]||{};
      progress.scores=progress.scores||{};
      progress.scores[lesson.id]={lastPercent:percent,bestPercent:Math.max(Number(previous.bestPercent)||0,percent),attempts:(Number(previous.attempts)||0)+1};
      scoreCycleSaved=true;
      if(await persistProgress()) $("activity-status").textContent="Resultado guardado en tu cuenta.";
    }
  }));

  $("save-writing")?.addEventListener("click",async()=>{progress.writing[lesson.id]=$("activity-response").value;if(await persistProgress())$("activity-status").textContent="Your work has been saved to your Firebase account.";});
  d.querySelectorAll("[data-save-task]").forEach(b=>b.addEventListener("click",async()=>{const k=Number(b.dataset.saveTask);progress.writing[itemKey(lesson,k,'t')]=$(`task-response-${k}`).value;if(await persistProgress())$("activity-status").textContent=`Task ${k+1} has been saved to your Firebase account.`;}));
  d.querySelectorAll("[data-save-notes]").forEach(b=>b.addEventListener("click",async()=>{const k=Number(b.dataset.saveNotes);progress.writing[itemKey(lesson,k,'s')]=$(`speaking-notes-${k}`).value;if(await persistProgress())$("activity-status").textContent=`Notes for situation ${k+1} have been saved to your Firebase account.`;}));
  $("complete-lesson")?.addEventListener("click",()=>{
    if(groups.length){
      const checked=groups.every((_,i)=>Object.prototype.hasOwnProperty.call(groupResults,i));
      if(!checked){$("activity-status").textContent="Antes de completar la lección, corrige todos los bloques de preguntas.";return;}
      const total=Object.values(groupResults).reduce((sum,result)=>sum+result.total,0);
      const correct=Object.values(groupResults).reduce((sum,result)=>sum+result.score,0);
      const percent=total?Math.round(correct/total*100):0;
      if(percent<70){$("activity-status").textContent="Has conseguido un "+percent+"%. Necesitas al menos un 70% para marcar esta lección como completada. Puedes repetir los ejercicios e intentarlo de nuevo.";return;}
    }
    completeLesson(lesson.id);
  });
  d.scrollIntoView({behavior:"smooth",block:"start"});
}

function escapeHtml(s){return String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));}

$("start-button")?.addEventListener("click",()=>{if(requireLogin()){renderDashboard();showView("academy-view");}});
$("continue-learning")?.addEventListener("click",()=>{
  if(!requireLogin())return;
  const level=$("continue-learning").dataset.level||"B1";
  const unit=Number($("continue-learning").dataset.unit||0);
  const lesson=Number($("continue-learning").dataset.lesson||0);
  selectedLevel=level;progress.currentLevel=level;selectedUnit=unit;
  const item=courseData[level].units[unit].lessons[lesson];
  openLevel(level);
  if(item) renderLesson(item);
});
$("open-full-route")?.addEventListener("click",()=>openLevel(progress.currentLevel||"B1"));
$("back-home")?.addEventListener("click",()=>showView("welcome-view"));
$("back-levels")?.addEventListener("click",()=>{if(requireLogin())showView("academy-view");});
document.querySelectorAll(".home-level").forEach(b=>b.addEventListener("click",async()=>{
  progress.currentLevel=b.dataset.level;
  renderDashboard();
  await persistProgress();
}));
document.querySelectorAll(".home-route-card").forEach(b=>b.addEventListener("click",()=>openLevel(b.dataset.level)));
$("auth-button")?.addEventListener("click",async()=>{if(currentUser){try{await signOut(auth);}catch(e){console.error(e);alert("No se pudo cerrar sesión.");}}else showLoginDialog();});
$("close-auth")?.addEventListener("click",()=>{if(currentUser)$("auth-dialog").close();else $("auth-message").textContent="Inicia sesión para continuar.";});
$("auth-dialog")?.addEventListener("cancel",e=>{if(!currentUser)e.preventDefault();});
$("auth-title").textContent="Accede a tu academia";$("auth-submit").textContent="Iniciar sesión";$("auth-toggle")?.classList.add("hidden");
$("auth-form")?.addEventListener("submit",async e=>{e.preventDefault();if(!auth){$("auth-message").textContent="Firebase no está disponible.";return;}$("auth-submit").disabled=true;$("auth-message").textContent="Comprobando acceso...";try{await signInWithEmailAndPassword(auth,$("auth-email").value.trim(),$("auth-password").value);$("auth-dialog").close();$("auth-form").reset();}catch(err){console.error(err);$("auth-message").textContent="No se pudo acceder. Comprueba el correo y la contraseña.";}finally{$("auth-submit").disabled=false;}});
try{
  const app=initializeApp(firebaseConfig);auth=getAuth(app);db=getFirestore(app);
  $("auth-message").textContent="Comprobando tu sesión...";$("auth-dialog").showModal();
  onAuthStateChanged(auth,async user=>{const old=currentUser?.uid;currentUser=user;$("auth-button").textContent=user?"Salir":"Acceder";if(user){if($("auth-dialog")?.open)$("auth-dialog").close();await loadProgress();openLevel(progress.currentLevel || "B1");}else{progress={completed:[],writing:{},scores:{},currentLevel:"B1"};updateProgress();showView("welcome-view");showLoginDialog(old?"Has cerrado sesión. Identifícate para continuar.":"Inicia sesión para acceder a la academia.");}});
}catch(e){console.error(e);showLoginDialog("No se pudo conectar con Firebase. Comprueba la configuración.");}
updateProgress();
