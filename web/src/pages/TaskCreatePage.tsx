import React, { useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Plus, ShieldCheck, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { MobileFrame, TopBar } from '@/components/layout/AppShell';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input, Textarea } from '@/components/ui/input';
import { SegmentedTabs, Switch } from '@/components/ui/switch';
import { createTask } from '@/services/tasks';
import type { ScoringRule, ScoringRuleMode, ScoreThresholdItem, TaskType } from '@/types';

export function TaskCreatePage() {
  const { classId: rawId } = useParams();
  const classId = Number(rawId || 0);
  const navigate = useNavigate();

  const [taskType, setTaskType] = useState<TaskType>('practice');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [distance, setDistance] = useState(18);
  const [totalEnds, setTotalEnds] = useState(6);
  const [arrowsPerEnd, setArrowsPerEnd] = useState(6);
  const [allowXRing, setAllowXRing] = useState(true);
  const [requireProxy, setRequireProxy] = useState(false);
  const [maxAttempts, setMaxAttempts] = useState(0);

  const [ruleMode, setRuleMode] = useState<ScoringRuleMode>('none');
  const [targetFullRing, setTargetFullRing] = useState(300);
  const [thresholds, setThresholds] = useState<ScoreThresholdItem[]>([
    { min_ring: 270, grade: 100, label: '优秀' },
    { min_ring: 240, grade: 90, label: '良好' },
    { min_ring: 200, grade: 80, label: '中等' },
    { min_ring: 160, grade: 60, label: '及格' },
    { min_ring: 0, grade: 0, label: '不及格' },
  ]);
  const [submitting, setSubmitting] = useState(false);

  const handleTypeChange = (next: TaskType) => {
    setTaskType(next);
    if (next === 'exam') {
      setRequireProxy(true);
      setMaxAttempts(1);
      if (ruleMode === 'none') setRuleMode('threshold_table');
    } else {
      setRequireProxy(false);
      setMaxAttempts(0);
    }
  };

  const buildRule = (): ScoringRule => {
    if (ruleMode === 'none') return { mode: 'none' };
    if (ruleMode === 'linear') {
      return {
        mode: 'linear',
        full_grade: 100,
        pass_grade: 60,
        target_full_ring: targetFullRing || totalEnds * arrowsPerEnd * 10,
      };
    }
    return {
      mode: 'threshold_table',
      full_grade: 100,
      pass_grade: 60,
      thresholds,
    };
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = title.trim();
    if (!cleaned) {
      toast.error('请输入任务或考试标题');
      return;
    }
    setSubmitting(true);
    try {
      const created = await createTask({
        class_id: classId,
        title: cleaned,
        description: description.trim(),
        task_type: taskType,
        distance,
        total_ends: totalEnds,
        arrows_per_end: arrowsPerEnd,
        allow_x_ring: allowXRing,
        require_proxy_scorer: taskType === 'exam' ? true : requireProxy,
        max_attempts: maxAttempts,
        scoring_rule: buildRule(),
        status: 'published',
      });
      toast.success('发布成功');
      navigate(`/tasks/${created.id}`, { replace: true });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <MobileFrame>
      <TopBar title="发布任务 / 考试" backTo={`/classes/${classId}`} />

      <main className="flex-1 p-4 pb-10">
        <form onSubmit={handleSubmit} className="space-y-4">
          <Card className="space-y-3">
            <label className="block text-xs font-bold text-slate-700">任务类型</label>
            <SegmentedTabs
              value={taskType}
              onChange={handleTypeChange}
              options={[
                { value: 'practice', label: '课堂任务' },
                { value: 'exam', label: '考试任务（防作弊）' },
              ]}
            />
            {taskType === 'exam' && (
              <div className="flex items-start gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
                <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" />
                <span>考试模式自动强制他人扫码代记，后端与数据库双层校验「记分员 ≠ 射手」。</span>
              </div>
            )}
          </Card>

          <Card className="space-y-3.5">
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-slate-700">任务标题</label>
              <Input
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder={taskType === 'exam' ? '如：期末18米射箭考试' : '如：第5周 18米基础练习'}
              />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                说明与注意事项（选填）
              </label>
              <Textarea
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="可填写场地、分组或考核要求"
              />
            </div>
          </Card>

          <Card className="space-y-3.5">
            <div className="grid grid-cols-3 gap-2.5">
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-600">射距(m)</label>
                <Input
                  type="number"
                  min={1}
                  max={200}
                  value={distance}
                  onChange={(e) => setDistance(Number(e.target.value) || 18)}
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-600">总组数</label>
                <Input
                  type="number"
                  min={1}
                  max={36}
                  value={totalEnds}
                  onChange={(e) => setTotalEnds(Number(e.target.value) || 6)}
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-600">每组箭数</label>
                <Input
                  type="number"
                  min={1}
                  max={12}
                  value={arrowsPerEnd}
                  onChange={(e) => setArrowsPerEnd(Number(e.target.value) || 6)}
                />
              </div>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">
                允许提交次数（0 为不限；考试建议设为 1）
              </label>
              <Input
                type="number"
                min={0}
                max={20}
                value={maxAttempts}
                onChange={(e) => setMaxAttempts(Math.max(0, Number(e.target.value) || 0))}
              />
            </div>

            <div className="flex items-center justify-between pt-1">
              <span className="text-sm font-medium text-slate-800">启用 X 环录入</span>
              <Switch checked={allowXRing} onCheckedChange={setAllowXRing} />
            </div>

            <div className="flex items-center justify-between">
              <div>
                <span className="text-sm font-medium text-slate-800">强制他人扫码代记</span>
                {taskType === 'exam' && (
                  <p className="text-[11px] text-rose-600">考试模式强制锁定开启</p>
                )}
              </div>
              <Switch
                checked={requireProxy}
                disabled={taskType === 'exam'}
                onCheckedChange={setRequireProxy}
              />
            </div>
          </Card>

          <Card className="space-y-3.5">
            <label className="block text-xs font-bold text-slate-700">计分与换算标准</label>
            <SegmentedTabs
              value={ruleMode}
              onChange={setRuleMode}
              options={[
                { value: 'none', label: '不换算' },
                { value: 'threshold_table', label: '分段对照表' },
                { value: 'linear', label: '线性折算' },
              ]}
            />

            {ruleMode === 'linear' && (
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-600">
                  满分基准环数（折算百分制）
                </label>
                <Input
                  type="number"
                  min={1}
                  value={targetFullRing}
                  onChange={(e) => setTargetFullRing(Number(e.target.value) || 0)}
                />
                <p className="mt-1.5 text-[11px] text-slate-500">
                  公式：min(100, 总环数 ÷ 满分环数 × 100)，≥60 为及格。
                </p>
              </div>
            )}

            {ruleMode === 'threshold_table' && (
              <div className="space-y-2">
                <div className="grid grid-cols-[1fr_1fr_1.2fr_36px] gap-2 text-center text-[11px] font-semibold text-slate-500">
                  <span>最低环数</span>
                  <span>对应分数</span>
                  <span>等级标签</span>
                  <span />
                </div>
                {thresholds.map((item, idx) => (
                  <div
                    key={idx}
                    className="grid grid-cols-[1fr_1fr_1.2fr_36px] items-center gap-2"
                  >
                    <Input
                      type="number"
                      className="h-9 px-2 text-center"
                      value={item.min_ring}
                      onChange={(e) => {
                        const v = Number(e.target.value) || 0;
                        setThresholds((prev) =>
                          prev.map((row, i) => (i === idx ? { ...row, min_ring: v } : row))
                        );
                      }}
                    />
                    <Input
                      type="number"
                      className="h-9 px-2 text-center"
                      value={item.grade}
                      onChange={(e) => {
                        const v = Number(e.target.value) || 0;
                        setThresholds((prev) =>
                          prev.map((row, i) => (i === idx ? { ...row, grade: v } : row))
                        );
                      }}
                    />
                    <Input
                      className="h-9 px-2 text-center"
                      value={item.label}
                      onChange={(e) => {
                        const v = e.target.value;
                        setThresholds((prev) =>
                          prev.map((row, i) => (i === idx ? { ...row, label: v } : row))
                        );
                      }}
                    />
                    <button
                      type="button"
                      onClick={() =>
                        thresholds.length > 1 &&
                        setThresholds((prev) => prev.filter((_, i) => i !== idx))
                      }
                      className="flex h-9 w-9 items-center justify-center rounded-lg text-rose-500 hover:bg-rose-50 cursor-pointer"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                ))}
                <Button
                  variant="outline"
                  size="sm"
                  className="w-full border-dashed"
                  onClick={() =>
                    setThresholds((prev) => [...prev, { min_ring: 0, grade: 0, label: '自定义' }])
                  }
                >
                  <Plus className="h-3.5 w-3.5" />
                  添加一个分档
                </Button>
              </div>
            )}
          </Card>

          <Button type="submit" size="lg" className="w-full" disabled={submitting}>
            {submitting
              ? '正在发布...'
              : `立即发布${taskType === 'exam' ? '考试任务' : '课堂任务'}`}
          </Button>
        </form>
      </main>
    </MobileFrame>
  );
}
