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

interface ThresholdDraftItem {
  min_ring: string;
  grade: string;
  label: string;
}

export function TaskCreatePage() {
  const { classId: rawId } = useParams();
  const classId = Number(rawId || 0);
  const navigate = useNavigate();

  const [taskType, setTaskType] = useState<TaskType>('practice');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [distance, setDistance] = useState('18');
  const [totalEnds, setTotalEnds] = useState('6');
  const [arrowsPerEnd, setArrowsPerEnd] = useState('6');
  const [allowXRing, setAllowXRing] = useState(true);
  const [requireProxy, setRequireProxy] = useState(false);
  const [maxAttempts, setMaxAttempts] = useState('0');

  const [ruleMode, setRuleMode] = useState<ScoringRuleMode>('none');
  const [targetFullRing, setTargetFullRing] = useState('300');
  const [thresholds, setThresholds] = useState<ThresholdDraftItem[]>([
    { min_ring: '270', grade: '100', label: '优秀' },
    { min_ring: '240', grade: '90', label: '良好' },
    { min_ring: '200', grade: '80', label: '中等' },
    { min_ring: '160', grade: '60', label: '及格' },
    { min_ring: '0', grade: '0', label: '不及格' },
  ]);
  const [submitting, setSubmitting] = useState(false);

  const handleTypeChange = (next: TaskType) => {
    setTaskType(next);
    if (next === 'exam') {
      setRequireProxy(true);
      setMaxAttempts('1');
      if (ruleMode === 'none') setRuleMode('threshold_table');
    } else {
      setRequireProxy(false);
      setMaxAttempts('0');
    }
  };

  const parseStrictInt = (raw: string): number | null => {
    const s = raw.trim();
    if (!/^-?\d+$/.test(s)) return null;
    const n = Number(s);
    return Number.isSafeInteger(n) ? n : null;
  };

  const parseStrictNumber = (raw: string): number | null => {
    const s = raw.trim();
    if (!s) return null;
    const n = Number(s);
    return Number.isFinite(n) ? n : null;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = title.trim();
    if (!cleaned) {
      toast.error('请输入任务或考试标题');
      return;
    }

    const parsedDistance = parseStrictInt(distance);
    if (parsedDistance === null || parsedDistance < 1 || parsedDistance > 200) {
      toast.error('射距必须为 1 ~ 200 之间的整数');
      return;
    }

    const parsedEnds = parseStrictInt(totalEnds);
    if (parsedEnds === null || parsedEnds < 1 || parsedEnds > 36) {
      toast.error('总组数必须为 1 ~ 36 之间的整数');
      return;
    }

    const parsedArrows = parseStrictInt(arrowsPerEnd);
    if (parsedArrows === null || parsedArrows < 1 || parsedArrows > 12) {
      toast.error('每组箭数必须为 1 ~ 12 之间的整数');
      return;
    }

    const parsedMaxAttempts = parseStrictInt(maxAttempts);
    if (parsedMaxAttempts === null || parsedMaxAttempts < 0 || parsedMaxAttempts > 20) {
      toast.error('允许提交次数必须为 0 ~ 20 之间的整数');
      return;
    }

    let scoringRule: ScoringRule;
    if (ruleMode === 'none') {
      scoringRule = { mode: 'none' };
    } else if (ruleMode === 'linear') {
      const parsedTarget = parseStrictNumber(targetFullRing);
      if (parsedTarget === null || parsedTarget <= 0) {
        toast.error('满分基准环数必须大于 0');
        return;
      }
      scoringRule = {
        mode: 'linear',
        full_grade: 100,
        pass_grade: 60,
        target_full_ring: parsedTarget,
      };
    } else {
      const parsedThresholds: ScoreThresholdItem[] = [];
      for (let i = 0; i < thresholds.length; i += 1) {
        const row = thresholds[i];
        const minRing = parseStrictInt(row.min_ring);
        const grade = parseStrictNumber(row.grade);
        if (minRing === null || minRing < 0) {
          toast.error(`第 ${i + 1} 档的最低环数必须为不小于 0 的整数`);
          return;
        }
        if (grade === null || grade < 0 || grade > 100) {
          toast.error(`第 ${i + 1} 档的对应分数必须在 0 ~ 100 之间`);
          return;
        }
        parsedThresholds.push({
          min_ring: minRing,
          grade,
          label: row.label.trim(),
        });
      }
      scoringRule = {
        mode: 'threshold_table',
        full_grade: 100,
        pass_grade: 60,
        thresholds: parsedThresholds,
      };
    }

    setSubmitting(true);
    try {
      const created = await createTask({
        class_id: classId,
        title: cleaned,
        description: description.trim(),
        task_type: taskType,
        distance: parsedDistance,
        total_ends: parsedEnds,
        arrows_per_end: parsedArrows,
        allow_x_ring: allowXRing,
        require_proxy_scorer: taskType === 'exam' ? true : requireProxy,
        max_attempts: parsedMaxAttempts,
        scoring_rule: scoringRule,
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
        <form onSubmit={handleSubmit} noValidate className="space-y-4">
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
                  type="text"
                  inputMode="numeric"
                  value={distance}
                  onChange={(e) => setDistance(e.target.value)}
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-600">总组数</label>
                <Input
                  type="text"
                  inputMode="numeric"
                  value={totalEnds}
                  onChange={(e) => setTotalEnds(e.target.value)}
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-600">每组箭数</label>
                <Input
                  type="text"
                  inputMode="numeric"
                  value={arrowsPerEnd}
                  onChange={(e) => setArrowsPerEnd(e.target.value)}
                />
              </div>
            </div>

            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">
                允许提交次数（0 为不限；考试建议设为 1）
              </label>
              <Input
                type="text"
                inputMode="numeric"
                value={maxAttempts}
                onChange={(e) => setMaxAttempts(e.target.value)}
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
                  type="text"
                  inputMode="decimal"
                  value={targetFullRing}
                  onChange={(e) => setTargetFullRing(e.target.value)}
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
                      type="text"
                      inputMode="numeric"
                      className="h-9 px-2 text-center"
                      value={item.min_ring}
                      onChange={(e) => {
                        const v = e.target.value;
                        setThresholds((prev) =>
                          prev.map((row, i) => (i === idx ? { ...row, min_ring: v } : row))
                        );
                      }}
                    />
                    <Input
                      type="text"
                      inputMode="decimal"
                      className="h-9 px-2 text-center"
                      value={item.grade}
                      onChange={(e) => {
                        const v = e.target.value;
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
                    setThresholds((prev) => [...prev, { min_ring: '0', grade: '0', label: '自定义' }])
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
