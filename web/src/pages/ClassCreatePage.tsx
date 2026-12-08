import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { MobileFrame, TopBar } from '@/components/layout/AppShell';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input, Textarea } from '@/components/ui/input';
import { createClass } from '@/services/classes';

export function ClassCreatePage() {
  const navigate = useNavigate();
  const [name, setName] = useState('');
  const [semester, setSemester] = useState('2026-2027-1');
  const [description, setDescription] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = name.trim();
    if (!cleaned) {
      toast.error('请输入班级名称');
      return;
    }
    setSubmitting(true);
    try {
      const created = await createClass({
        name: cleaned,
        semester: semester.trim(),
        description: description.trim(),
      });
      toast.success('班级创建成功，现在可以批量导入学生名单');
      navigate(`/classes/${created.id}`, { replace: true });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <MobileFrame>
      <TopBar title="创建班级" backTo="/classes" />

      <main className="flex-1 p-4">
        <Card className="p-5">
          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-slate-700">班级名称</label>
              <Input
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="如：2026秋 射箭基础(1)班"
              />
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                学期标识（选填）
              </label>
              <Input
                value={semester}
                onChange={(e) => setSemester(e.target.value)}
                placeholder="如：2026-2027-1"
              />
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                班级说明（选填）
              </label>
              <Textarea
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="可填写上课时间、场地与考核安排"
              />
            </div>

            <p className="rounded-xl bg-slate-50 px-3 py-2.5 text-xs leading-relaxed text-slate-500">
              创建后可在班级内上传 .xlsx / .csv 名单或粘贴学号姓名批量建号，并自动导出初始密码表。
            </p>

            <Button type="submit" size="lg" className="w-full" disabled={submitting}>
              {submitting ? '正在创建...' : '创建班级'}
            </Button>
          </form>
        </Card>
      </main>
    </MobileFrame>
  );
}
