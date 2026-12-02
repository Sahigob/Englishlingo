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
  const stats = getCourseStats(selectedLevel);
  const completedUnits = courseData[selectedLevel].units.filter(unit =>
    unit.lessons.every(lesson => progress.completed.includes(lesson.id))
  ).length;
  $("unit-list").innerHTML = `
    <div class="path-overview">
      <div class="path-overview-row"><span>PROGRESO DE ${selectedLevel}</span><strong>${stats.percent}%</strong></div>
      <div class="path-progress-track"><span style="width:${stats.percent}%"></span></div>
      <small>${stats.done} de ${stats.total} lecciones · ${completedUnits}/12 unidades</small>
    </div>`;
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
  activeLesson = lesson;
  const d = $("lesson-detail");
  d.classList.remove("hidden");
  $("lesson-list").classList.add("hidden");
  $("course-view").classList.add("is-learning");

  const items = [];
  if (lesson.questions?.length) lesson.questions.forEach(q => items.push({ q, context: lesson.passage || "", audio: lesson.audio || "" }));
  (lesson.texts || []).forEach(t => (t.questions || []).forEach(q => items.push({ q, context: (t.title || "") + "\n\n" + (t.passage || ""), audio: "" })));
  (lesson.tracks || []).forEach(t => (t.questions || []).forEach(q => items.push({ q, context: "", audio: t.transcript || "", audioTitle: t.title })));

  let index = 0, correct = 0, answered = false;
  const safe = value => escapeHtml(value ?? "");
  const header = '<div class="duo-session-top"><button id="back-to-path" class="path-back">← Salir de la sesión</button><span>' + selectedLevel + ' · ' + safe(lesson.skill) + '</span></div><div class="duo-session-progress"><span id="duo-session-progress-bar"></span></div><div class="duo-session-meta"><span id="duo-session-counter"></span><span>' + (lesson.duration || 10) + ' min aprox.</span></div>';
  const theory = (lesson.rule ? '<div class="duo-session-rule"><strong>Recuerda</strong><p>' + safe(lesson.rule) + '</p></div>' : '') + (lesson.examples ? '<div class="duo-session-rule"><strong>Ejemplos</strong>' + lesson.examples.map(x => '<p><b>' + safe(x[0]) + ':</b> ' + safe(x[1]) + '</p>').join("") + '</div>' : '') + (lesson.vocab ? '<div class="duo-session-rule"><strong>Vocabulario útil</strong>' + renderPairs(lesson.vocab) + '</div>' : '');
  const intro = '<div class="duo-session-intro"><span class="lesson-session-kicker">' + selectedLevel + ' · ' + safe(lesson.skill) + '</span><h2>' + safe(lesson.title) + '</h2><p>' + safe(lesson.intro || "Practica y aprende paso a paso.") + '</p></div>' + theory;

  if (!items.length) {
    let extra = "";
    if (lesson.vocab) extra += '<div class="duo-session-rule"><strong>Vocabulario útil</strong>' + renderPairs(lesson.vocab) + '</div>';
    if (lesson.examples) extra += '<div class="duo-session-rule"><strong>Ejemplos</strong>' + lesson.examples.map(x => '<p><b>' + safe(x[0]) + ':</b> ' + safe(x[1]) + '</p>').join("") + '</div>';
    if (lesson.prompt) extra += '<div class="writing-task"><h3>' + safe(lesson.prompt) + '</h3><p>' + safe(lesson.wordCount || "") + '</p><textarea id="duo-open-response" rows="8" placeholder="Escribe aquí tu respuesta...">' + safe(progress.writing[lesson.id] || "") + '</textarea><button id="duo-save-open" class="button outline">Guardar mi respuesta</button></div>';
    if (lesson.tasks) extra += lesson.tasks.map((t,k) => '<div class="writing-task"><h3>' + safe(t.title) + '</h3><p>' + safe(t.prompt) + '</p><p>' + safe(t.wordCount || "") + '</p><textarea id="duo-task-' + k + '" rows="7" placeholder="Escribe aquí...">' + safe(progress.writing[itemKey(lesson,k,"t")] || "") + '</textarea><button class="button outline" data-duo-save-task="' + k + '">Guardar respuesta</button><details><summary>Ver ejemplo</summary>' + formatText(t.modelAnswer || "") + '</details></div>').join("");
    if (lesson.situations) extra += lesson.situations.map((t,k) => '<div class="writing-task"><h3>' + safe(t.title) + '</h3><p>' + safe(t.prompt) + '</p><ul>' + (t.usefulPhrases || []).map(x => '<li>' + safe(x) + '</li>').join("") + '</ul><textarea id="duo-speaking-' + k + '" rows="6" placeholder="Prepara tus ideas...">' + safe(progress.writing[itemKey(lesson,k,"s")] || "") + '</textarea><button class="button outline" data-duo-save-speaking="' + k + '">Guardar mis notas</button><details><summary>Ver respuesta modelo</summary>' + formatText(t.modelAnswer || "") + '</details></div>').join("");
    d.innerHTML = header + intro + extra + '<button id="duo-finish-open" class="button primary">Terminar actividad</button><p id="duo-open-status" class="feedback" aria-live="polite"></p>';
    $("back-to-path")?.addEventListener("click", () => { d.classList.add("hidden"); $("lesson-list").classList.remove("hidden"); $("course-view").classList.remove("is-learning"); });
    $("duo-save-open")?.addEventListener("click", async () => { progress.writing[lesson.id] = $("duo-open-response").value; if (await persistProgress()) $("duo-open-status").textContent = "Respuesta guardada en tu cuenta."; });
    d.querySelectorAll("[data-duo-save-task]").forEach(b => b.addEventListener("click", async () => { const k=Number(b.dataset.duoSaveTask); progress.writing[itemKey(lesson,k,"t")]=$("duo-task-"+k).value; if(await persistProgress()) $("duo-open-status").textContent="Respuesta guardada."; }));
    d.querySelectorAll("[data-duo-save-speaking]").forEach(b => b.addEventListener("click", async () => { const k=Number(b.dataset.duoSaveSpeaking); progress.writing[itemKey(lesson,k,"s")]=$("duo-speaking-"+k).value; if(await persistProgress()) $("duo-open-status").textContent="Notas guardadas."; }));
    $("duo-finish-open")?.addEventListener("click", () => completeLesson(lesson.id));
    return;
  }

  d.innerHTML = header + intro + '<section id="duo-question-card" class="duo-question-card" aria-live="polite"></section>';
  $("back-to-path")?.addEventListener("click", () => {
    if (!confirm("¿Quieres salir de la sesión?")) return;
    d.classList.add("hidden"); $("lesson-list").classList.remove("hidden"); $("course-view").classList.remove("is-learning");
  });

  function showQuestion() {
    answered = false;
    const item = items[index], q = item.q;
    $("duo-session-progress-bar").style.width = Math.round(index / items.length * 100) + "%";
    $("duo-session-counter").textContent = "PREGUNTA " + (index + 1) + " DE " + items.length;
    const context = item.context ? '<div class="duo-question-context">' + safe(item.context) + '</div>' : "";
    const listen = item.audio ? '<button id="duo-listen" class="button outline">▶ Escuchar ' + safe(item.audioTitle || "el audio") + '</button>' : "";
    const options = (q.options || []).map((option,k) => '<button class="duo-answer" data-answer="' + k + '"><span class="duo-answer-letter">' + String.fromCharCode(65+k) + '</span><span>' + safe(option) + '</span></button>').join("");
    $("duo-question-card").innerHTML = context + listen + '<p class="duo-question-type">' + safe(lesson.skill || "PRACTICE") + '</p><h2>' + safe(q.q) + '</h2><div class="duo-answer-list">' + options + '</div><div id="duo-feedback" class="duo-feedback hidden" aria-live="polite"></div><button id="duo-continue" class="button primary hidden">' + (index === items.length - 1 ? "Ver resultado" : "Continuar") + ' →</button>';
    $("duo-listen")?.addEventListener("click", () => speakScript(item.audio));
    $("duo-question-card").querySelectorAll("[data-answer]").forEach(button => button.addEventListener("click", () => {
      if (answered) return;
      answered = true;
      const chosen = Number(button.dataset.answer), isCorrect = chosen === Number(q.answer);
      if (isCorrect) correct++;
      $("duo-question-card").querySelectorAll("[data-answer]").forEach((b,k) => {
        b.disabled = true;
        if (k === Number(q.answer)) b.classList.add("is-correct");
        else if (k === chosen) b.classList.add("is-wrong");
      });
      const feedback = $("duo-feedback");
      feedback.classList.remove("hidden");
      feedback.classList.add(isCorrect ? "feedback-correct" : "feedback-wrong");
      feedback.innerHTML = '<strong>' + (isCorrect ? "¡Muy bien!" : "No pasa nada, seguimos aprendiendo.") + '</strong><p>' + safe(isCorrect ? (q.explanation || "Respuesta correcta.") : 'La respuesta correcta es: ' + (q.options?.[q.answer] || "") + '. ' + (q.explanation || "")) + '</p>';
      $("duo-continue").classList.remove("hidden");
    }));
    $("duo-continue")?.addEventListener("click", async () => {
      index++;
      if (index < items.length) showQuestion();
      else await finishSession();
    });
  }

  async function finishSession() {
    const percent = Math.round(correct / items.length * 100);
    const previous = progress.scores?.[lesson.id] || {};
    progress.scores = progress.scores || {};
    progress.scores[lesson.id] = { lastPercent: percent, bestPercent: Math.max(Number(previous.bestPercent) || 0, percent), attempts: (Number(previous.attempts) || 0) + 1, lastCorrect: correct, lastTotal: items.length };
    const saved = await persistProgress();
    $("duo-session-progress-bar").style.width = "100%";
    $("duo-session-counter").textContent = "SESIÓN TERMINADA";
    $("duo-question-card").innerHTML = '<div class="duo-session-result"><div class="duo-result-icon">' + (percent >= 70 ? "★" : "↻") + '</div><p class="lesson-session-kicker">FIN DE LA SESIÓN</p><h2>' + (percent >= 70 ? "¡Buen trabajo!" : "¡Sigue practicando!") + '</h2><strong class="duo-result-score">' + percent + '%</strong><p>Has acertado ' + correct + ' de ' + items.length + ' preguntas.</p><p>' + (percent >= 70 ? "Has alcanzado el 70%. Lección completada." : "Necesitas un 70% para completar esta lección. Puedes repetirla para mejorar.") + '</p><p class="exam-note">' + (saved ? "Resultado guardado en tu cuenta." : "No se pudo guardar el resultado. Comprueba tu conexión e inténtalo de nuevo.") + '</p><div class="duo-result-actions"><button id="duo-repeat" class="button outline">Repetir sesión</button>' + (percent >= 70 ? '<button id="duo-done" class="button primary">Continuar mi camino →</button>' : '') + '</div></div>';
    $("duo-repeat")?.addEventListener("click", () => renderLesson(lesson));
    $("duo-done")?.addEventListener("click", () => completeLesson(lesson.id));
  }
  showQuestion();
  d.scrollIntoView({ behavior: "smooth", block: "start" });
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
