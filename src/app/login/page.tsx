import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getSessionUser } from "@/lib/auth";
import { LoginForm } from "./login-form";
import { Logo } from "@/components/logo";

export const metadata: Metadata = { title: "Sign in" };

const FLOW = ["Idea", "Create", "AI assist", "Review", "Schedule", "Publish", "Analyse"];

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  if (await getSessionUser()) redirect("/");
  const { next } = await searchParams;

  return (
    <div className="flex min-h-screen bg-page">
      <div className="flex flex-1 items-center justify-center px-5 py-12">
        <div className="w-full max-w-[400px] view-enter">
          <div className="mb-10 flex items-center gap-3">
            <Logo size={42} />
            <div>
              <div className="text-[17px] font-bold leading-tight tracking-[-0.3px]">LookAround</div>
              <div className="text-[10.5px] font-semibold uppercase tracking-[1.5px] text-primary">Social</div>
            </div>
          </div>
          <h1 className="text-[28px] font-bold tracking-[-0.8px]">Welcome back</h1>
          <p className="mt-1.5 text-[14px] text-ink-2">Sign in to plan and publish for every LookAround brand.</p>
          <LoginForm next={next ?? "/"} />
          <p className="mt-8 text-[12px] text-muted">Internal tool · LookAround Private Limited. Access is managed by your Super Admin.</p>
        </div>
      </div>

      <div className="relative hidden flex-1 overflow-hidden lg:flex" style={{ background: "linear-gradient(165deg,#0A0E1C 0%,#13152B 45%,#1E2A5A 100%)" }}>
        <div className="blob-1 absolute -left-24 top-16 h-80 w-80 rounded-full opacity-50 blur-3xl" style={{ background: "#2563EB" }} />
        <div className="blob-2 absolute bottom-10 right-0 h-96 w-96 rounded-full opacity-40 blur-3xl" style={{ background: "#3B82F6" }} />
        <div className="blob-3 absolute left-1/3 top-1/2 h-64 w-64 rounded-full opacity-30 blur-3xl" style={{ background: "#60A5FA" }} />
        <div className="relative z-10 flex flex-col justify-end p-14 text-white">
          <div className="text-[11px] font-semibold uppercase tracking-[2.5px] text-[#93C5FD]">One workflow, every brand</div>
          <h2 className="mt-3 max-w-md text-[38px] font-bold leading-[1.1] tracking-[-1.2px]">
            Write once. Tailor per platform. Publish on time.
          </h2>
          <div className="mt-8 flex max-w-lg flex-wrap items-center gap-2">
            {FLOW.map((step, i) => (
              <span key={step} className="flex items-center gap-2">
                <span className="rounded-full border border-white/15 bg-white/8 px-3 py-1 text-[12px] font-medium text-white/90 backdrop-blur">{step}</span>
                {i < FLOW.length - 1 && <span className="text-white/35">›</span>}
              </span>
            ))}
          </div>
          <div className="mt-10 flex gap-3 text-[12px] text-white/60">
            <span>Instagram</span>·<span>Facebook</span>·<span>LinkedIn</span>·<span>YouTube</span>
          </div>
        </div>
      </div>
    </div>
  );
}
