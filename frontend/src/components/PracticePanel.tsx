import { useState } from 'react';
import type { Job } from '../types';

export function PracticePanel({ job }: { job: Job }) {
  const comp = job.compatibility;
  const skill = comp?.matchedSkills[0];
  const gap = comp?.missingSkills[0];
  const check = comp?.review?.checks[0];
  const questions = [
    '¿Qué te interesa del cargo de ' + job.title + (job.company ? ' en ' + job.company : '') + '?',
    skill ? 'Cuéntame una situación en la que usaste ' + skill + '. ¿Qué resultado obtuviste?'
      : 'Cuéntame cómo resolviste una dificultad en un trabajo o proyecto anterior.',
    check ? 'La oferta menciona «' + check + '». ¿Qué puedes acreditar y qué necesitas aclarar?'
      : gap ? '¿Qué experiencia tienes con ' + gap + ' y cómo abordarías lo que aún te falta aprender?'
      : '¿Cómo organizas tu trabajo cuando coinciden dos pedidos urgentes?',
    '¿Qué te gustaría preguntar al equipo sobre las tareas y condiciones del cargo?',
  ];
  const [step, setStep] = useState(0);
  const [answers, setAnswers] = useState<string[]>([]);
  const [feedback, setFeedback] = useState(false);
  const answer = answers[step] || '';
  const tips: string[] = [];
  if (answer.trim().split(/\s+/).length < 12) tips.push('Agrega un ejemplo concreto que puedas explicar en persona.');
  if (step === 0 && !job.title.toLowerCase().split(/\s+/).some(w => w.length > 3 && answer.toLowerCase().includes(w)))
    tips.push('Relaciona tu motivación con una tarea específica del cargo.');
  if (step === 1 && !/logré|resultado|mejor|reduj|aument|\d/i.test(answer))
    tips.push('Cierra con un resultado observable. Usa cifras solo si las conoces.');
  if (step === 2) tips.push('Distingue lo que ya has hecho de lo que estás aprendiendo.');
  if (step === 3 && !answer.includes('?')) tips.push('Formula una pregunta directa sobre el equipo, los turnos o las expectativas.');
  const move = (n: number) => { setStep(n); setFeedback(false); };
  return <section className="card-pad space-y-4">
    <p className="text-xs text-muted">Práctica local · Tus respuestas se borran al salir de esta pestaña.</p>
    {step === questions.length ? <>
      <h3 className="font-bold">Resumen de la entrevista</h3>
      {questions.map((q,i) => <div key={i} className="space-y-1 text-sm">
        <button className="text-left font-semibold text-primary" onClick={() => move(i)}>{q}</button>
        <p className="whitespace-pre-wrap break-words">{answers[i]}</p>
      </div>)}
      <button className="btn-secondary" onClick={() => { setAnswers([]); move(0); }}>Volver a practicar</button>
    </> : <>
      <p className="text-xs font-semibold text-primary">Pregunta {step+1} de {questions.length}</p>
      <label htmlFor="practice-answer" className="block font-semibold">{questions[step]}</label>
      <textarea id="practice-answer" className="input min-h-36" value={answer} maxLength={2400}
        onChange={e => { const next = [...answers]; next[step] = e.target.value; setAnswers(next); setFeedback(false); }} />
      {feedback && <div role="status" className="space-y-1 rounded-lg bg-surface2 p-3 text-sm">
        {(tips.length ? tips : ['Ensaya en voz alta y comprueba que tu ejemplo responda directamente a la pregunta.']).map(t => <p key={t}>{t}</p>)}
      </div>}
      <div className="flex flex-wrap gap-2">
        {step > 0 && <button type="button" className="btn-secondary" onClick={() => move(step-1)}>Anterior</button>}
        <button className="btn-primary" disabled={!answer.trim()} onClick={() => feedback ? move(step+1) : setFeedback(true)}>
          {!feedback ? 'Revisar respuesta' : step === 3 ? 'Ver resumen' : 'Siguiente pregunta'}
        </button>
      </div>
    </>}
  </section>;
}
