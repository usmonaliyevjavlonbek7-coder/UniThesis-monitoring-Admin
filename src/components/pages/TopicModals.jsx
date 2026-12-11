import React, { useState } from 'react';
import { Save, Send } from 'lucide-react';
import { useApp } from '../../store/AppContext.jsx';
import { CATEGORIES, DEGREE_TYPES } from '../../constants/thesis.js';
import { proposeTopic, saveTopic } from '../../store/actions.js';
import { shortName, supervisorLoad } from '../../utils/helpers.js';
import { Button, Field, Input, Select, Textarea } from '../ui/index.jsx';
import { Modal } from '../ui/Overlay.jsx';

const useForm = (initial) => {
  const [form, setForm] = useState(initial);
  return [form, (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }))];
};
const supervisorOptions = (data) => data.supervisors.map((s) => [s.id, `${shortName(s.name)}, ${s.university} (${supervisorLoad(data, s.id)}/${s.quota})`]);

export function TopicFormModal({ topic, onClose }) {
  const { data, run } = useApp();
  const [busy, setBusy] = useState(false);
  const [form, set] = useForm(topic
    ? { title: topic.title, description: topic.description, category: topic.category, type: topic.type, supervisorId: topic.supervisorId }
    : { title: '', description: '', category: CATEGORIES[0], type: 'bachelor', supervisorId: data.supervisors[0]?.id || '' });
  const locked = Boolean(topic && topic.status !== 'free');
  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    const ok = await run(saveTopic, { id: topic?.id, form });
    setBusy(false);
    if (ok) onClose();
  };
  return (
    <Modal wide title={topic ? 'Mavzuni tahrirlash' : 'Yangi mavzu qo‘shish'} onClose={onClose}
      footer={<>
        <Button variant="secondary" onClick={onClose}>Bekor qilish</Button>
        <Button type="submit" form="topic-form" icon={Save} disabled={busy}>{busy ? 'Saqlanmoqda…' : 'Saqlash'}</Button>
      </>}>
      <form id="topic-form" onSubmit={submit} className="grid gap-4 sm:grid-cols-2">
        <div className="sm:col-span-2"><Field label="Mavzu nomi" hint="Kamida 15 ta belgi"><Input value={form.title} onChange={set('title')} maxLength={220} /></Field></div>
        <div className="sm:col-span-2"><Field label="Qisqacha tavsif" hint="Kamida 20 ta belgi"><Textarea rows={3} value={form.description} onChange={set('description')} maxLength={600} /></Field></div>
        <Field label="Ta’lim darajasi"><Select disabled={locked} value={form.type} onChange={set('type')} options={Object.entries(DEGREE_TYPES)} /></Field>
        <Field label="Yo‘nalish"><Select value={form.category} onChange={set('category')} options={CATEGORIES.map((c) => [c, c])} /></Field>
        <div className="sm:col-span-2"><Field label="Ilmiy rahbar" hint={locked ? 'Band yoki tasdiqlangan mavzuda daraja va rahbar o‘zgartirilmaydi.' : undefined}><Select disabled={locked} value={form.supervisorId} onChange={set('supervisorId')} options={supervisorOptions(data)} /></Field></div>
      </form>
    </Modal>
  );
}

export function ProposalModal({ onClose }) {
  const { data, student, run } = useApp();
  const [busy, setBusy] = useState(false);
  const [form, set] = useForm({ title: '', reason: '', category: CATEGORIES[0], supervisorId: (data.supervisors.find((s) => supervisorLoad(data, s.id) < s.quota) || data.supervisors[0])?.id || '' });
  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    const ok = await run(proposeTopic, { studentId: student.id, form });
    setBusy(false);
    if (ok) onClose();
  };
  return (
    <Modal wide title="O‘z mavzusini taklif qilish" subtitle={`${DEGREE_TYPES[student.type]} darajasi uchun`} onClose={onClose}
      footer={<>
        <Button variant="secondary" onClick={onClose}>Bekor qilish</Button>
        <Button type="submit" form="proposal-form" icon={Send} disabled={busy}>{busy ? 'Yuborilmoqda…' : 'Taklifni yuborish'}</Button>
      </>}>
      <form id="proposal-form" onSubmit={submit} className="grid gap-4 sm:grid-cols-2">
        <div className="sm:col-span-2"><Field label="Taklif etilayotgan mavzu" hint="Kamida 15 ta belgi"><Input value={form.title} onChange={set('title')} maxLength={220} /></Field></div>
        <Field label="Yo‘nalish"><Select value={form.category} onChange={set('category')} options={CATEGORIES.map((c) => [c, c])} /></Field>
        <Field label="Ilmiy rahbar"><Select value={form.supervisorId} onChange={set('supervisorId')} options={supervisorOptions(data)} /></Field>
        <div className="sm:col-span-2"><Field label="Asoslash" hint={`Dolzarbligi va kutilayotgan natijani yozing. ${form.reason.trim().length}/30 (kamida)`}><Textarea rows={5} value={form.reason} onChange={set('reason')} maxLength={800} /></Field></div>
      </form>
    </Modal>
  );
}
