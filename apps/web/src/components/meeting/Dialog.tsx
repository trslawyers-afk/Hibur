"use client";

export function Dialog(props: { title: string; children?: React.ReactNode; actions: React.ReactNode; testId?: string }) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4" role="dialog" aria-modal="true" data-testid={props.testId}>
      <div className="w-full max-w-md rounded-2xl bg-white p-6 text-slate-900 shadow-xl">
        <h2 className="text-lg font-bold">{props.title}</h2>
        {props.children && <div className="mt-2 text-sm text-slate-600">{props.children}</div>}
        <div className="mt-5 flex flex-wrap justify-end gap-2">{props.actions}</div>
      </div>
    </div>
  );
}
