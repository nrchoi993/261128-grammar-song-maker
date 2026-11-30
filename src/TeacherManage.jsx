import { useEffect, useState } from 'react';
import { STAGES } from '../shared/stages.js';

const HELP_LABEL = { '': '선택 전', high: '🌱 많이', mid: '🌿 보통', low: '🌳 조금' };
const stageOptions = (none) => [<option key="none" value="">{none}</option>, ...STAGES.map((label, index) => <option key={index} value={index}>{index + 1}단계 ({label})까지</option>)];

/** Room settings (name, joining, open stages, delete) and student management (edit, help level, unlock, bulk delete). */
export function ManagePanel({ room, students, busy, act, api, notify, onChanged, onDeleted, onDetail }) {
  const [name, setName] = useState(room.name);
  const [drafts, setDrafts] = useState({});
  const [checked, setChecked] = useState([]);
  useEffect(() => { setName(room.name); setDrafts({}); setChecked([]); }, [room.id, room.name]);
  useEffect(() => { setChecked(previous => previous.filter(id => students.some(student => student.id === id))); }, [students]);

  const draft = student => ({ number: student.number, name: student.name, helpMode: student.helpMode || '', stageUnlock: Number.isInteger(student.stageUnlock) ? student.stageUnlock : '', ...drafts[student.id] });
  const setDraft = (id, patch) => setDrafts(previous => ({ ...previous, [id]: { ...previous[id], ...patch } }));
  const dirty = student => { const d = draft(student); return d.number !== student.number || d.name !== student.name || d.helpMode !== (student.helpMode || '') || d.stageUnlock !== (Number.isInteger(student.stageUnlock) ? student.stageUnlock : ''); };

  async function saveName(event) {
    event.preventDefault();
    if (!name.trim() || name.trim() === room.name) return;
    await act('rename', async () => { await api('renameRoom', { roomId: room.id, name: name.trim() }); await onChanged(); notify('반 이름을 바꿨어요. 참여 코드는 그대로예요.', 'success'); });
  }
  async function setOpen(open) { await act('toggle', async () => { await api('toggleRoom', { roomId: room.id, open }); await onChanged(); }); }
  async function setLimit(value) {
    const maxStage = value === '' ? null : Number(value);
    await act('limit', async () => { await api('setStageLimit', { roomId: room.id, maxStage }); await onChanged(); notify(maxStage === null ? '모든 단계를 열었어요.' : `${maxStage + 1}단계까지 열었어요.`, 'success'); });
  }
  async function removeRoom() {
    if (!window.confirm(`‘${room.name}’ 반과 학생 ${students.length}명의 기록을 모두 삭제할까요? 되돌릴 수 없어요. 먼저 CSV를 내려받아 두세요.`)) return;
    await act('delete', async () => { await api('deleteRoom', { roomId: room.id }); await onDeleted(); notify('반을 삭제했어요.', 'success'); });
  }
  async function saveStudent(student) {
    const d = draft(student);
    const payload = { roomId: room.id, studentId: student.id };
    if (d.number.trim() !== student.number) payload.number = d.number.trim();
    if (d.name.trim() !== student.name) payload.name = d.name.trim();
    if (d.helpMode !== (student.helpMode || '')) payload.helpMode = d.helpMode;
    if (d.stageUnlock !== (Number.isInteger(student.stageUnlock) ? student.stageUnlock : '')) payload.stageUnlock = d.stageUnlock === '' ? null : Number(d.stageUnlock);
    if (payload.name !== undefined && !window.confirm(`이름을 ‘${payload.name}’(으)로 바꾸면, 학생은 다음부터 이 이름으로 들어와야 해요. 바꿀까요?`)) return;
    await act(`save-${student.id}`, async () => {
      await api('updateStudent', payload);
      setDrafts(previous => { const next = { ...previous }; delete next[student.id]; return next; });
      await onChanged();
      notify(`${d.number} ${d.name} 학생 정보를 저장했어요.`, 'success');
    });
  }
  async function removeChecked() {
    const names = students.filter(student => checked.includes(student.id)).map(student => `${student.number} ${student.name}`);
    if (!window.confirm(`${names.length}명의 기록을 삭제할까요? 되돌릴 수 없어요.\n${names.slice(0, 10).join(', ')}${names.length > 10 ? ' …' : ''}`)) return;
    await act('remove-many', async () => { const result = await api('removeStudents', { roomId: room.id, studentIds: checked }); setChecked([]); await onChanged(); notify(`${result.removed}명의 기록을 삭제했어요.`, 'success'); });
  }
  const allChecked = students.length > 0 && checked.length === students.length;

  return <section className="stack manage" aria-label="반·학생 관리">
    <section className="card stack">
      <h2>반 설정</h2>
      <form className="input-action" onSubmit={saveName}><label className="sr-only" htmlFor="room-name-edit">반 이름</label><input id="room-name-edit" value={name} maxLength={60} onChange={event => setName(event.target.value)} /><button className="btn" disabled={Boolean(busy) || !name.trim() || name.trim() === room.name}>이름 저장</button></form>
      <label className="switch-row"><input type="checkbox" checked={room.open !== false} onChange={event => setOpen(event.target.checked)} disabled={Boolean(busy)} /><span><b>새 학생 참여 허용</b><small>끄면 처음 오는 학생은 못 들어와요. 이미 참여한 학생은 계속할 수 있어요.</small></span></label>
      <label className="field">이번 차시에 열 단계<select value={Number.isInteger(room.maxStage) ? room.maxStage : ''} onChange={event => setLimit(event.target.value)} disabled={Boolean(busy)}>{stageOptions('모든 단계 열기')}</select><small className="muted">정한 단계까지만 갈 수 있어요. 그다음 단계는 학생 화면에 🔒로 보여요. 학생별로 더 열어 줄 수도 있어요(아래 표).</small></label>
      <div><button type="button" className="btn small danger" onClick={removeRoom} disabled={Boolean(busy)}>반 삭제</button></div>
    </section>

    <section className="card stack">
      <div className="section-heading"><h2>학생 관리 <small className="muted">{students.length}명</small></h2><button type="button" className="btn small danger" disabled={!checked.length || Boolean(busy)} onClick={removeChecked}>선택한 {checked.length}명 삭제</button></div>
      {!students.length ? <p className="muted">아직 들어온 학생이 없어요.</p> : <div className="table-wrap"><table className="data-table manage-table">
        <thead><tr>
          <th scope="col"><input type="checkbox" aria-label="전체 선택" checked={allChecked} onChange={event => setChecked(event.target.checked ? students.map(student => student.id) : [])} /></th>
          <th scope="col">학번</th><th scope="col">이름</th><th scope="col">단계</th><th scope="col">영어 작사 도움</th><th scope="col">이 학생만 더 열기</th><th scope="col"><span className="sr-only">저장</span></th>
        </tr></thead>
        <tbody>{students.map(student => { const d = draft(student); const changed = dirty(student); return <tr key={student.id} className={changed ? 'dirty' : ''}>
          <td><input type="checkbox" aria-label={`${student.number} ${student.name} 선택`} checked={checked.includes(student.id)} onChange={event => setChecked(previous => event.target.checked ? [...previous, student.id] : previous.filter(id => id !== student.id))} /></td>
          <td><input className="cell-input short" aria-label="학번" value={d.number} maxLength={20} onChange={event => setDraft(student.id, { number: event.target.value })} /></td>
          <td><input className="cell-input" aria-label="이름" value={d.name} maxLength={30} onChange={event => setDraft(student.id, { name: event.target.value })} /></td>
          <td><span className="badge">{student.stage + 1}. {STAGES[student.stage]}</span></td>
          <td><select aria-label="영어 작사 도움 단계" value={d.helpMode} onChange={event => setDraft(student.id, { helpMode: event.target.value })}>{Object.entries(HELP_LABEL).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></td>
          <td><select aria-label="이 학생만 더 열 단계" value={d.stageUnlock} onChange={event => setDraft(student.id, { stageUnlock: event.target.value === '' ? '' : Number(event.target.value) })}>{stageOptions('반 설정 따르기')}</select></td>
          <td className="row-actions"><button type="button" className="btn small primary" disabled={!changed || Boolean(busy) || !d.number.trim() || !d.name.trim()} onClick={() => saveStudent(student)}>저장</button><button type="button" className="btn small ghost" onClick={() => onDetail(student.id)}>상세</button></td>
        </tr>; })}</tbody>
      </table></div>}
      <small className="muted">이름이나 학번을 바꾸면, 학생은 다음부터 바뀐 정보로 들어와야 해요. 도움 단계는 학생도 화면에서 바꿀 수 있어요.</small>
    </section>
  </section>;
}
