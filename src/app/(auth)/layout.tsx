import { AGENCY_NAME, AGENCY_TERRITORY, SENDER_NAME } from "@/lib/brand";
export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-screen items-center justify-center bg-page px-4">
      <div className="w-full max-w-sm">
        <div className="mb-5 text-center">
          <div className="text-[17px] font-semibold tracking-tight">{AGENCY_NAME}</div>
          <div className="text-xs text-muted">Referral &amp; Revenue CRM</div>
        </div>
        <div className="rounded-lg border border-line bg-surface p-5">{children}</div>
        <p className="mt-4 text-center text-[11px] text-muted">Private system. Contains confidential client information.</p>
      </div>
    </div>
  );
}
