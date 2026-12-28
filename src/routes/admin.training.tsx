import { pageHead } from "@/lib/pageHead";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Loader2, Send, GraduationCap } from "lucide-react";
import { listAgents } from "@/lib/agents.functions";
import {
  listAgentTraining, saveAgentTraining, removeAgentTraining,
} from "@/lib/foundry-training.functions";

export const Route = createFileRoute("/admin/training")({
  head: () => pageHead("تدريب الوكلاء", "تدريب الوكلاء في منصة عزبوت للمحادثة وإدارة الوكلاء."), component: AgentTrainingPage });

function AgentTrainingPage() {
  const qc = useQueryClient();
  const loadAgents = useServerFn(listAgents);
  const loadExamples = useServerFn(listAgentTraining);
  const saveExample = useServerFn(saveAgentTraining);
  const removeExample = useServerFn(removeAgentTraining);
  const [selected, setSelected] = useState("");
  const [question, setQuestion] = useState("");
  const [answer, setAnswer] = useState("");
  const [notice, setNotice] = useState("");
  const agents = useQuery({
    queryKey: ["admin","agents"],
    queryFn: () => loadAgents(),
  });
  const foundryAgents = (agents.data || []).filter((agent) => ["foundry", "ollama"].includes(agent.provider));
  const agentId = foundryAgents.some((agent) => agent.id === selected) ? selected : (foundryAgents[0]?.id || "");
  const agent = foundryAgents.find((a) => a.id === agentId);
  const examples = useQuery({
    queryKey: ["admin","training",agentId],
    queryFn: () => loadExamples({ data: { agentId } }),
    enabled: Boolean(agentId),
    retry: false,
  });
  const save = useMutation({
    mutationFn: () => saveExample({ data: { agentId, question, answer } }),
    onSuccess: async () => {
      setQuestion(""); setAnswer("");
      await qc.invalidateQueries({ queryKey: ["admin","training",agentId] });
      setNotice("تم حفظ مثال التدريب داخل قاعدة عزبوت؛ لم يُطبق على النموذج.");
    },
  });
  const remove = useMutation({
    mutationFn: (id: string) => removeExample({ data: { agentId, id } }),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ["admin","training",agentId] });
    },
  });
  const error = [agents.error, examples.error, save.error, remove.error].find(Boolean) as Error | undefined;

  return (
    <div dir="rtl" className="mx-auto max-w-6xl space-y-5">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold"><GraduationCap className="h-6 w-6"/>تدريب واختبار الوكلاء</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            أمثلة تدريب محفوظة لكل وكيل. نشر التدريب السحابي متوقف؛ يمكن تعديل تعليمات الوكيل من لوحة Ollama.
          </p>
        </div>
        <Link to="/admin/agents" className="rounded-xl border border-black/10 bg-white px-4 py-2 text-sm">إعدادات Ollama</Link>
      </header>
          <section className="rounded-2xl border border-black/5 bg-white p-5 shadow-sm">
            <label className="block text-sm font-semibold" htmlFor="agent-train-select">اختر الوكيل</label>
            <select id="agent-train-select" value={agentId}
              onChange={(e) => { setSelected(e.target.value); setNotice(""); }}
              className="mt-2 w-full rounded-xl border border-black/10 bg-white px-4 py-3 text-sm">
              {foundryAgents.map((a) => (
                <option key={a.id} value={a.id}>{a.name} — {a.agent_name} — v{a.agent_version}</option>
              ))}
            </select>
            {agent && (
              <div className="mt-3 flex flex-wrap items-center gap-3">
                <span className="text-xs text-muted-foreground">الإصدار المسجل: {agent.agent_version}</span>
              </div>
            )}
          </section>
          <section className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
            <form onSubmit={(e) => { e.preventDefault(); setNotice(""); save.mutate(); }}
              className="space-y-4 rounded-2xl border border-black/5 bg-white p-5">
              <h2 className="font-bold">إضافة مثال تدريبي للوكيل المحدد</h2>
              <label className="block text-sm">سؤال العميل
                <textarea required maxLength={4000} rows={4} value={question}
                  onChange={(e) => setQuestion(e.target.value)}
                  className="mt-1 w-full rounded-lg border p-3" />
              </label>
              <label className="block text-sm">الإجابة المعتمدة
                <textarea required maxLength={8000} rows={6} value={answer}
                  onChange={(e) => setAnswer(e.target.value)}
                  className="mt-1 w-full rounded-lg border p-3" />
              </label>
              <button type="submit" disabled={!agentId || save.isPending || !question.trim() || !answer.trim()}
                className="inline-flex items-center gap-2 rounded-lg bg-[#ffb900] px-4 py-2 text-sm font-semibold text-[#030957] disabled:opacity-50">
                <Send className="h-4 w-4"/> حفظ المثال
              </button>
            </form>
            <div className="rounded-2xl border border-black/5 bg-white p-5">
              <h2 className="font-bold">أمثلة الوكيل ({examples.data?.length || 0})</h2>
              {examples.isLoading && <Loader2 className="mt-3 h-4 w-4 animate-spin"/>}
              <div className="mt-3 max-h-[420px] space-y-2 overflow-y-auto">
                {examples.data?.map((ex) => (
                  <div key={ex.id} className="rounded-xl bg-[#f4f5fb] p-3 text-sm">
                    <p className="font-semibold">س: {ex.question}</p>
                    <p className="mt-2 whitespace-pre-wrap text-muted-foreground">ج: {ex.answer}</p>
                    <button type="button" disabled={remove.isPending}
                      onClick={() => remove.mutate(ex.id)}
                      className="mt-2 text-xs text-red-700">حذف المثال</button>
                  </div>
                ))}
              </div>
            </div>
          </section>
          {notice && <p role="status" className="rounded-xl border border-blue-100 bg-blue-50 p-3 text-sm">{notice}</p>}
          {error && <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error.message}</p>}
    </div>
  );
}
