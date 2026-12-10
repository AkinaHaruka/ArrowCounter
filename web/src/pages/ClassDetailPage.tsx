import { useCallback, useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowRightLeft,
  CheckSquare,
  ChevronRight,
  Copy,
  Download,
  FileSpreadsheet,
  KeyRound,
  Pencil,
  Plus,
  ShieldCheck,
  Square,
  Trash2,
  Upload,
  UserMinus,
} from 'lucide-react';
import { toast } from 'sonner';
import { LoadingState, MobileFrame, TopBar, WeChatDownloadHint } from '@/components/layout/AppShell';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Dialog } from '@/components/ui/dialog';
import { Input, Textarea } from '@/components/ui/input';
import { SegmentedTabs } from '@/components/ui/switch';
import { cn } from '@/lib/utils';
import {
  batchRemoveClassMembers,
  batchResetStudentPasswords,
  disbandClass,
  downloadRosterTemplate,
  getClassDetail,
  getClassRankings,
  importClassStudents,
  listClassMembers,
  removeClassMember,
  resetStudentPassword,
  transferClass,
  updateClass,
} from '@/services/classes';
import { listTasks } from '@/services/tasks';
import type {
  ArcheryClass,
  ArcheryTask,
  ClassMember,
  ClassRankingsResponse,
  ResetPasswordResponse,
} from '@/types';

export function ClassDetailPage() {
  const { classId: rawId } = useParams();
  const classId = Number(rawId || 0);
  const navigate = useNavigate();

  const [cls, setCls] = useState<ArcheryClass | null>(null);
  const [tasks, setTasks] = useState<ArcheryTask[]>([]);
  const [members, setMembers] = useState<ClassMember[]>([]);
  const [rankings, setRankings] = useState<ClassRankingsResponse | null>(null);
  const [activeTab, setActiveTab] = useState<'tasks' | 'members' | 'rankings'>('tasks');
  const [loading, setLoading] = useState(true);

  // Batch import dialog
  const [importOpen, setImportOpen] = useState(false);
  const [importMode, setImportMode] = useState<'file' | 'text'>('file');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [pastedText, setPastedText] = useState('');
  const [importing, setImporting] = useState(false);

  // Reset password result dialog
  const [resetResult, setResetResult] = useState<ResetPasswordResponse | null>(null);
  const [resettingId, setResettingId] = useState<number | null>(null);

  // Disband class confirmation dialog
  const [disbandOpen, setDisbandOpen] = useState(false);
  const [disbandConfirmName, setDisbandConfirmName] = useState('');
  const [disbanding, setDisbanding] = useState(false);

  // Edit / transfer class dialog
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsTab, setSettingsTab] = useState<'edit' | 'transfer'>('edit');
  const [editName, setEditName] = useState('');
  const [editSemester, setEditSemester] = useState('');
  const [editDescription, setEditDescription] = useState('');
  const [savingClass, setSavingClass] = useState(false);
  const [transferUsername, setTransferUsername] = useState('');
  const [transferring, setTransferring] = useState(false);

  // Multi-select batch student management
  const [batchMode, setBatchMode] = useState(false);
  const [selectedStudentIds, setSelectedStudentIds] = useState<number[]>([]);
  const [batchWorking, setBatchWorking] = useState(false);

  const loadAll = useCallback(async () => {
    if (!classId) return;
    setLoading(true);
    try {
      const [c, t, m, r] = await Promise.all([
        getClassDetail(classId),
        listTasks({ class_id: classId }),
        listClassMembers(classId),
        getClassRankings(classId),
      ]);
      setCls(c);
      setTasks(t);
      setMembers(m.results || []);
      setRankings(r);
    } finally {
      setLoading(false);
    }
  }, [classId]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const handleDownloadTemplate = async () => {
    try {
      await downloadRosterTemplate();
      toast.success('导入模板已开始下载');
    } catch {
      // toast handled in apiDownloadFile
    }
  };

  const handleImportSubmit = async () => {
    if (importMode === 'file' && !selectedFile) {
      toast.error('请先选择 .xlsx 或 .csv 学生名单文件');
      return;
    }
    if (importMode === 'text' && !pastedText.trim()) {
      toast.error('请粘贴学生名单（每行：学号 姓名）');
      return;
    }
    setImporting(true);
    try {
      const summary = await importClassStudents(
        classId,
        importMode === 'file' ? { file: selectedFile! } : { text: pastedText }
      );
      toast.success(
        `导入完成：共 ${summary.total} 人（新建 ${summary.created} 人，沿用已有账号 ${summary.existing} 人），初始密码表已下载`
      );
      setImportOpen(false);
      setSelectedFile(null);
      setPastedText('');
      setActiveTab('members');
      await loadAll();
    } finally {
      setImporting(false);
    }
  };

  const handleResetPassword = async (member: ClassMember) => {
    const confirmed = window.confirm(
      `确定为「${member.real_name || member.display_name} (${member.student_no || ''})」重置登录密码吗？旧密码将立即失效。`
    );
    if (!confirmed) return;
    setResettingId(member.student_id);
    try {
      const res = await resetStudentPassword(classId, member.student_id);
      setResetResult(res);
      await loadAll();
    } finally {
      setResettingId(null);
    }
  };

  const handleRemoveMember = async (member: ClassMember) => {
    const confirmed = window.confirm(
      `确定将「${member.real_name || member.display_name}」移出本班级吗？（其历史成绩记录将予以保留）`
    );
    if (!confirmed) return;
    await removeClassMember(classId, member.student_id);
    toast.success('已移出班级');
    await loadAll();
  };

  const copyPassword = async (pwd: string) => {
    try {
      await navigator.clipboard.writeText(pwd);
      toast.success('新密码已复制');
    } catch {
      toast.info(`新密码：${pwd}`);
    }
  };

  const handleDisbandClass = async () => {
    if (!cls || disbanding) return;
    setDisbanding(true);
    try {
      const res = await disbandClass(cls.id);
      setDisbandOpen(false);
      toast.success(
        `班级已解散，已清理 ${res.deleted_tasks} 个任务与 ${res.deleted_sessions} 条成绩记录`
      );
      navigate('/classes', { replace: true });
    } finally {
      setDisbanding(false);
    }
  };

  const openClassSettings = (tab: 'edit' | 'transfer' = 'edit') => {
    if (!cls) return;
    setEditName(cls.name);
    setEditSemester(cls.semester || '');
    setEditDescription(cls.description || '');
    setTransferUsername('');
    setSettingsTab(tab);
    setSettingsOpen(true);
  };

  const handleSaveClassInfo = async () => {
    if (!cls || savingClass) return;
    const trimmedName = editName.trim();
    if (!trimmedName) {
      toast.error('班级名称不能为空');
      return;
    }
    setSavingClass(true);
    try {
      const updated = await updateClass(cls.id, {
        name: trimmedName,
        semester: editSemester.trim(),
        description: editDescription.trim(),
      });
      setCls(updated);
      setSettingsOpen(false);
      toast.success('班级信息已更新');
    } finally {
      setSavingClass(false);
    }
  };

  const handleTransferClass = async () => {
    if (!cls || transferring) return;
    const target = transferUsername.trim();
    if (!target) {
      toast.error('请输入受让教师的用户名或工号');
      return;
    }
    const confirmed = window.confirm(
      `确定将班级「${cls.name}」转让给教师「${target}」吗？\n转让完成后，你将不再可见和管理该班级。`
    );
    if (!confirmed) return;
    setTransferring(true);
    try {
      const res = await transferClass(cls.id, target);
      setSettingsOpen(false);
      toast.success(res.detail || '班级转让成功');
      navigate('/classes', { replace: true });
    } finally {
      setTransferring(false);
    }
  };

  const toggleSelectStudent = (studentId: number) => {
    setSelectedStudentIds((prev) =>
      prev.includes(studentId) ? prev.filter((id) => id !== studentId) : [...prev, studentId]
    );
  };

  const allSelected = members.length > 0 && selectedStudentIds.length === members.length;

  const toggleSelectAll = () => {
    if (allSelected) {
      setSelectedStudentIds([]);
    } else {
      setSelectedStudentIds(members.map((m) => m.student_id));
    }
  };

  const handleBatchRemove = async () => {
    if (selectedStudentIds.length === 0 || batchWorking) return;
    const confirmed = window.confirm(
      `确定将选中的 ${selectedStudentIds.length} 名学生移出本班级吗？（其历史成绩记录将予以保留）`
    );
    if (!confirmed) return;
    setBatchWorking(true);
    try {
      const res = await batchRemoveClassMembers(classId, selectedStudentIds);
      toast.success(res.detail || `已移出 ${res.removed_count} 名学生`);
      setSelectedStudentIds([]);
      setBatchMode(false);
      await loadAll();
    } finally {
      setBatchWorking(false);
    }
  };

  const handleBatchResetPasswords = async () => {
    if (selectedStudentIds.length === 0 || batchWorking) return;
    const confirmed = window.confirm(
      `确定批量重置选中的 ${selectedStudentIds.length} 名学生的登录密码，并导出新密码 Excel 吗？旧密码将立即失效。`
    );
    if (!confirmed) return;
    setBatchWorking(true);
    try {
      const res = await batchResetStudentPasswords(classId, selectedStudentIds);
      toast.success(`已为 ${res.count} 名学生重置密码，新密码表（${res.filename}）已开始下载`);
      setSelectedStudentIds([]);
      setBatchMode(false);
      await loadAll();
    } finally {
      setBatchWorking(false);
    }
  };

  if (loading || !cls) {
    return (
      <MobileFrame>
        <TopBar title="班级详情" backTo="/classes" />
        <LoadingState />
      </MobileFrame>
    );
  }

  return (
    <MobileFrame>
      <TopBar title={cls.name} backTo="/classes" dark />

      {/* 顶部班级概览 */}
      <section className="bg-gradient-to-b from-[#16324F] to-[#234B74] px-4 pt-1 pb-5 text-white">
        <p className="text-xs text-white/75">
          {cls.semester ? `${cls.semester} · ` : ''}授课教师：{cls.teacher.display_name} ·{' '}
          {cls.member_count} 名学生
        </p>
        {cls.description && (
          <p className="mt-1.5 text-xs leading-relaxed text-white/85">{cls.description}</p>
        )}

        {cls.is_owner && (
          <div className="mt-4 space-y-2">
            <div className="grid grid-cols-2 gap-2.5">
              <Button variant="gold" size="sm" onClick={() => navigate(`/tasks/create/${cls.id}`)}>
                <Plus className="h-4 w-4" />
                发布任务 / 考试
              </Button>
              <Button
                size="sm"
                className="bg-white/15 text-white hover:bg-white/25"
                onClick={() => setImportOpen(true)}
              >
                <Upload className="h-4 w-4" />
                批量导入学生
              </Button>
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <Button
                size="sm"
                className="bg-white/10 text-white hover:bg-white/20"
                onClick={() => openClassSettings('edit')}
              >
                <Pencil className="h-3.5 w-3.5" />
                编辑班级信息
              </Button>
              <Button
                size="sm"
                className="bg-white/10 text-white hover:bg-white/20"
                onClick={() => openClassSettings('transfer')}
              >
                <ArrowRightLeft className="h-3.5 w-3.5" />
                转让给其他教师
              </Button>
            </div>
          </div>
        )}
      </section>

      <main className="flex-1 space-y-4 p-4 pb-10">
        <SegmentedTabs
          value={activeTab}
          onChange={setActiveTab}
          options={[
            { value: 'tasks', label: `任务 (${tasks.length})` },
            { value: 'members', label: `花名册 (${members.length})` },
            { value: 'rankings', label: '综合榜' },
          ]}
        />

        {/* Tab 1: 任务与考试 */}
        {activeTab === 'tasks' && (
          <div className="space-y-3">
            {tasks.length === 0 ? (
              <Card className="py-10 text-center text-xs text-slate-400">
                {cls.is_owner ? '尚未发布任务，点击上方「发布任务 / 考试」' : '教师暂未发布任务'}
              </Card>
            ) : (
              tasks.map((task) => (
                <Card
                  key={task.id}
                  onClick={() => navigate(`/tasks/${task.id}`)}
                  className="cursor-pointer transition-all hover:border-slate-300"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-2">
                      <Badge variant={task.is_exam ? 'danger' : 'default'}>
                        {task.task_type_display}
                      </Badge>
                      <span className="truncate text-sm font-bold text-slate-900">
                        {task.title}
                      </span>
                    </div>
                    <Badge variant={task.status === 'published' ? 'success' : 'muted'}>
                      {task.status_display}
                    </Badge>
                  </div>

                  <div className="mt-2 flex flex-wrap items-center gap-2.5 text-xs text-slate-500">
                    <span className="tabular-nums">
                      {task.distance}m · {task.total_ends}组×{task.arrows_per_end}箭
                    </span>
                    <span>已完成 {task.completed_student_count} 人</span>
                    {task.require_proxy_scorer && (
                      <span className="inline-flex items-center gap-0.5 font-medium text-rose-600">
                        <ShieldCheck className="h-3 w-3" />
                        强制代记
                      </span>
                    )}
                  </div>

                  {task.my_best_session && (
                    <div className="mt-2.5 flex items-center justify-between rounded-xl bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-700">
                      <span>
                        我的最佳：{task.my_best_session.total_score} 环
                        {task.my_best_session.converted_grade
                          ? ` · 折算 ${task.my_best_session.converted_grade} 分`
                          : ''}
                      </span>
                      <ChevronRight className="h-3.5 w-3.5" />
                    </div>
                  )}
                </Card>
              ))
            )}
          </div>
        )}

        {/* Tab 2: 班级花名册（教师端严格展示真实姓名与学号 + 批量管理/重置密码） */}
        {activeTab === 'members' && (
          <div className="space-y-3">
            {cls.is_owner && (
              <div className="flex items-center justify-between gap-2 rounded-2xl border border-slate-200 bg-white px-4 py-3">
                <div className="min-w-0 text-xs text-slate-600">
                  <p className="font-bold text-slate-900">花名册管理</p>
                  <p className="mt-0.5 text-slate-500">支持导入名单与多选批量处理</p>
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  {members.length > 0 && (
                    <Button
                      variant={batchMode ? 'secondary' : 'outline'}
                      size="sm"
                      onClick={() => {
                        setBatchMode((prev) => !prev);
                        setSelectedStudentIds([]);
                      }}
                    >
                      <CheckSquare className="h-3.5 w-3.5" />
                      {batchMode ? '退出多选' : '批量管理'}
                    </Button>
                  )}
                  <Button size="sm" onClick={() => setImportOpen(true)}>
                    <FileSpreadsheet className="h-4 w-4" />
                    导入
                  </Button>
                </div>
              </div>
            )}

            {cls.is_owner && batchMode && members.length > 0 && (
              <Card className="space-y-2.5 border-[#16324F]/20 bg-slate-50/90 p-3.5">
                <div className="flex items-center justify-between">
                  <button
                    type="button"
                    onClick={toggleSelectAll}
                    className="flex items-center gap-2 text-xs font-bold text-[#16324F] cursor-pointer"
                  >
                    {allSelected ? (
                      <CheckSquare className="h-4 w-4 text-[#16324F]" />
                    ) : (
                      <Square className="h-4 w-4 text-slate-400" />
                    )}
                    {allSelected ? '取消全选' : '全选本班学生'}
                  </button>
                  <span className="text-xs font-semibold text-slate-600 tabular-nums">
                    已选 {selectedStudentIds.length} / {members.length} 人
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <Button
                    size="sm"
                    disabled={selectedStudentIds.length === 0 || batchWorking}
                    onClick={handleBatchResetPasswords}
                  >
                    <Download className="h-3.5 w-3.5" />
                    {batchWorking ? '处理中...' : '批量重置并导出'}
                  </Button>
                  <Button
                    variant="destructive"
                    size="sm"
                    disabled={selectedStudentIds.length === 0 || batchWorking}
                    onClick={handleBatchRemove}
                  >
                    <UserMinus className="h-3.5 w-3.5" />
                    批量移出班级
                  </Button>
                </div>

                <WeChatDownloadHint />
              </Card>
            )}

            {members.length === 0 ? (
              <Card className="py-10 text-center text-xs text-slate-400">
                暂无学生，点击「批量导入学生」上传花名册
              </Card>
            ) : (
              <Card className="divide-y divide-slate-100 p-0">
                {members.map((m) => {
                  const isSelected = selectedStudentIds.includes(m.student_id);
                  return (
                    <div
                      key={m.student_id}
                      onClick={() => {
                        if (cls.is_owner && batchMode) {
                          toggleSelectStudent(m.student_id);
                        }
                      }}
                      className={cn(
                        'flex items-center justify-between gap-2 px-4 py-3 transition-colors',
                        cls.is_owner && batchMode && 'cursor-pointer',
                        cls.is_owner && batchMode && isSelected && 'bg-[#16324F]/5'
                      )}
                    >
                      <div className="flex min-w-0 items-center gap-2.5">
                        {cls.is_owner && batchMode && (
                          <span className="shrink-0">
                            {isSelected ? (
                              <CheckSquare className="h-4 w-4 text-[#16324F]" />
                            ) : (
                              <Square className="h-4 w-4 text-slate-300" />
                            )}
                          </span>
                        )}
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="truncate text-sm font-bold text-slate-900">
                              {m.real_name || '未填姓名'}
                            </span>
                            {cls.is_owner && m.must_change_password && (
                              <Badge variant="gold" className="text-[10px]">
                                未改初密
                              </Badge>
                            )}
                          </div>
                          <p className="mt-0.5 text-xs text-slate-500 tabular-nums">
                            学号：{m.student_no || '-'} · 已完成 {m.completed_tasks_count} 项任务
                          </p>
                        </div>
                      </div>

                      {cls.is_owner && !batchMode && (
                        <div className="flex shrink-0 items-center gap-1.5">
                          <Button
                            variant="outline"
                            size="sm"
                            disabled={resettingId === m.student_id}
                            onClick={() => handleResetPassword(m)}
                          >
                            <KeyRound className="h-3.5 w-3.5" />
                            重置密码
                          </Button>
                          <button
                            type="button"
                            title="移出班级"
                            onClick={() => handleRemoveMember(m)}
                            className="flex h-9 w-9 items-center justify-center rounded-lg text-rose-500 hover:bg-rose-50 cursor-pointer"
                          >
                            <UserMinus className="h-4 w-4" />
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </Card>
            )}
          </div>
        )}

        {/* Tab 3: 班级综合排行榜 */}
        {activeTab === 'rankings' && (
          <div className="space-y-3">
            {rankings?.my_rank && (
              <div className="rounded-2xl bg-[#16324F]/10 px-4 py-3 text-xs font-bold text-[#16324F]">
                我的综合排名：第 {rankings.my_rank.rank} 名 · 箭均{' '}
                {rankings.my_rank.avg_arrow_score} 环
              </div>
            )}

            {!rankings || rankings.rankings.length === 0 ? (
              <Card className="py-10 text-center text-xs text-slate-400">暂无已结算成绩</Card>
            ) : (
              <Card className="divide-y divide-slate-100 p-0">
                {rankings.rankings.map((r) => (
                  <div key={r.student_id} className="flex items-center gap-3 px-4 py-3">
                    <div
                      className={cn(
                        'flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xs font-extrabold tabular-nums',
                        r.rank === 1
                          ? 'bg-amber-400 text-slate-900'
                          : r.rank === 2
                            ? 'bg-slate-300 text-slate-900'
                            : r.rank === 3
                              ? 'bg-orange-300 text-slate-900'
                              : 'bg-slate-100 text-slate-500'
                      )}
                    >
                      {r.rank}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span className="truncate text-sm font-bold text-slate-900">
                          {r.real_name}
                        </span>
                        <span className="text-xs text-slate-400 tabular-nums">{r.student_no}</span>
                      </div>
                      <p className="mt-0.5 text-[11px] text-slate-500 tabular-nums">
                        {r.sessions_count}场 / {r.total_arrows}箭 · 方差 {r.avg_variance}
                      </p>
                    </div>
                    <div className="shrink-0 text-right tabular-nums">
                      <span className="text-base font-extrabold text-[#16324F]">
                        {r.avg_arrow_score}
                      </span>
                      <span className="ml-0.5 text-[11px] text-slate-400">均环</span>
                    </div>
                  </div>
                ))}
              </Card>
            )}
          </div>
        )}
        {/* 教师危险操作区：解散班级 */}
        {cls.is_owner && (
          <Card className="border-rose-200 bg-rose-50/40">
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-xs font-bold text-rose-700">解散班级</p>
                <p className="mt-0.5 text-[11px] leading-relaxed text-rose-600/85">
                  永久删除本班级及所有班级任务、考试与关联成绩记录（不影响学生账号及自由练习）
                </p>
              </div>
              <Button
                variant="destructive"
                size="sm"
                className="shrink-0"
                onClick={() => {
                  setDisbandConfirmName('');
                  setDisbandOpen(true);
                }}
              >
                <Trash2 className="h-3.5 w-3.5" />
                解散班级
              </Button>
            </div>
          </Card>
        )}
      </main>

      {/* 批量导入学生弹窗 */}
      <Dialog
        open={importOpen}
        onClose={() => !importing && setImportOpen(false)}
        title="批量导入学生并导出初始密码"
      >
        <div className="space-y-4">
          <WeChatDownloadHint />

          <SegmentedTabs
            value={importMode}
            onChange={setImportMode}
            options={[
              { value: 'file', label: '上传 .xlsx / .csv' },
              { value: 'text', label: '粘贴文本批量导入' },
            ]}
          />

          {importMode === 'file' ? (
            <div className="space-y-3">
              <Button variant="outline" size="sm" className="w-full" onClick={handleDownloadTemplate}>
                <Download className="h-4 w-4" />
                下载标准导入模板 (.xlsx)
              </Button>

              <label className="flex cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed border-slate-200 bg-slate-50 px-4 py-6 text-center transition-colors hover:border-[#16324F]/50">
                <Upload className="h-6 w-6 text-slate-400" />
                <span className="mt-2 text-xs font-semibold text-slate-700">
                  {selectedFile ? selectedFile.name : '点击选择 .xlsx 或 .csv 名单文件'}
                </span>
                <span className="mt-1 text-[11px] text-slate-400">
                  需包含「学号」「姓名」两列，自动识别表头与 GBK/UTF-8 编码
                </span>
                <input
                  type="file"
                  accept=".xlsx,.csv"
                  className="hidden"
                  onChange={(e) => setSelectedFile(e.target.files?.[0] || null)}
                />
              </label>
            </div>
          ) : (
            <div className="space-y-1.5">
              <label className="block text-xs font-semibold text-slate-700">
                每行一条「学号 姓名」（支持直接从 Excel 复制粘贴）
              </label>
              <Textarea
                rows={6}
                value={pastedText}
                onChange={(e) => setPastedText(e.target.value)}
                placeholder={'20260001 张小明\n20260002 李华\n20260003 陈思'}
                className="font-mono text-xs"
              />
            </div>
          )}

          <p className="rounded-xl bg-slate-50 px-3 py-2 text-[11px] leading-relaxed text-slate-500">
            新学生将自动生成 8 位随机初始密码（首次登录强制改密）；已有学号不会覆盖原密码。导入成功后将直接下载包含初始密码的 .xlsx 分发表。
          </p>

          <div className="grid grid-cols-2 gap-2.5">
            <Button variant="secondary" disabled={importing} onClick={() => setImportOpen(false)}>
              取消
            </Button>
            <Button disabled={importing} onClick={handleImportSubmit}>
              {importing ? '导入生成中...' : '导入并下载密码表'}
            </Button>
          </div>
        </div>
      </Dialog>

      {/* 重置密码一次性展示弹窗 */}
      <Dialog
        open={Boolean(resetResult)}
        onClose={() => setResetResult(null)}
        title="密码已重置（仅展示一次）"
      >
        {resetResult && (
          <div className="space-y-4 text-center">
            <p className="text-xs text-slate-600">
              学生 <strong>{resetResult.real_name}</strong>（学号 {resetResult.student_no}）的新密码如下，请现场告知学生并在首次登录后修改：
            </p>
            <div className="rounded-2xl border border-amber-300 bg-amber-50 py-4 font-mono text-2xl font-extrabold tracking-widest text-[#16324F]">
              {resetResult.new_password}
            </div>
            <div className="grid grid-cols-2 gap-2.5">
              <Button variant="secondary" onClick={() => setResetResult(null)}>
                我已告知
              </Button>
              <Button onClick={() => copyPassword(resetResult.new_password)}>
                <Copy className="h-4 w-4" />
                复制密码
              </Button>
            </div>
          </div>
        )}
      </Dialog>
      {/* 编辑 / 转让班级弹窗 */}
      <Dialog
        open={settingsOpen}
        onClose={() => !savingClass && !transferring && setSettingsOpen(false)}
        title="班级设置与转让"
      >
        <div className="space-y-4">
          <SegmentedTabs
            value={settingsTab}
            onChange={setSettingsTab}
            options={[
              { value: 'edit', label: '编辑班级信息' },
              { value: 'transfer', label: '转让给其他教师' },
            ]}
          />

          {settingsTab === 'edit' ? (
            <div className="space-y-3">
              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-slate-700">班级名称</label>
                <Input
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  placeholder="例如：2026春 周三射箭基础1班"
                  disabled={savingClass}
                />
              </div>
              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-slate-700">学期（可选）</label>
                <Input
                  value={editSemester}
                  onChange={(e) => setEditSemester(e.target.value)}
                  placeholder="例如：2026春"
                  disabled={savingClass}
                />
              </div>
              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-slate-700">班级说明（可选）</label>
                <Textarea
                  rows={3}
                  value={editDescription}
                  onChange={(e) => setEditDescription(e.target.value)}
                  placeholder="填写上课地点、器材要求或考核说明"
                  disabled={savingClass}
                />
              </div>
              <div className="grid grid-cols-2 gap-2.5 pt-1">
                <Button variant="secondary" disabled={savingClass} onClick={() => setSettingsOpen(false)}>
                  取消
                </Button>
                <Button disabled={savingClass} onClick={handleSaveClassInfo}>
                  {savingClass ? '保存中...' : '保存修改'}
                </Button>
              </div>
            </div>
          ) : (
            <div className="space-y-3.5">
              <div className="flex items-start gap-2.5 rounded-2xl border border-amber-200 bg-amber-50 p-3 text-amber-800">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                <p className="text-xs leading-relaxed">
                  受让账号必须为<strong>教师角色（teacher）</strong>。转让完成后，该班级及名下全部任务、花名册和成绩管理权将立即移交给对方，你将不再在前端看到该班级。
                </p>
              </div>
              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-slate-700">
                  受让教师用户名（或工号）
                </label>
                <Input
                  value={transferUsername}
                  onChange={(e) => setTransferUsername(e.target.value)}
                  placeholder="输入目标教师登录账号"
                  disabled={transferring}
                />
              </div>
              <div className="grid grid-cols-2 gap-2.5 pt-1">
                <Button variant="secondary" disabled={transferring} onClick={() => setSettingsOpen(false)}>
                  取消
                </Button>
                <Button
                  variant="destructive"
                  disabled={transferring || !transferUsername.trim()}
                  onClick={handleTransferClass}
                >
                  {transferring ? '转让中...' : '确认转让班级'}
                </Button>
              </div>
            </div>
          )}
        </div>
      </Dialog>

      {/* 解散班级危险确认弹窗 */}
      <Dialog
        open={disbandOpen}
        onClose={() => !disbanding && setDisbandOpen(false)}
        title="确认解散班级"
      >
        <div className="space-y-4">
          <div className="flex items-start gap-2.5 rounded-2xl border border-rose-200 bg-rose-50 p-3.5 text-rose-700">
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-rose-600" />
            <div className="space-y-1 text-xs leading-relaxed">
              <p className="font-extrabold">此操作不可恢复，将永久删除：</p>
              <p>• 班级「{cls.name}」及全部花名册成员关系（{cls.member_count} 人）</p>
              <p>• 该班级发布的全部任务与考试（{tasks.length} 项）</p>
              <p>• 所有归属于该班级及任务/考试的学生射箭成绩记录</p>
              <p className="pt-1 text-rose-600/90">注：学生账号本人及其自由练习记录将被保留。</p>
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs font-semibold text-slate-700">
              请输入班级名称 <span className="font-bold text-rose-600">{cls.name}</span> 以确认解散
            </label>
            <Input
              value={disbandConfirmName}
              onChange={(e) => setDisbandConfirmName(e.target.value)}
              placeholder={`输入：${cls.name}`}
              disabled={disbanding}
            />
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <Button variant="secondary" disabled={disbanding} onClick={() => setDisbandOpen(false)}>
              取消
            </Button>
            <Button
              variant="destructive"
              disabled={disbanding || disbandConfirmName.trim() !== cls.name}
              onClick={handleDisbandClass}
            >
              {disbanding ? '解散中...' : '永久解散班级'}
            </Button>
          </div>
        </div>
      </Dialog>
    </MobileFrame>
  );
}
