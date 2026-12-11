import React from 'react';

export const ProductivityTooltip = ({ active, payload, label }: any) => {
  if (active && payload && payload.length) {
    const data = payload[0].payload;
    const total = data.value;
    
    const items = [
      { label: 'Parecer (Concluído)', value: data.parecerConcluido, color: '#0000CD' },
      { label: 'Parecer (Rascunho)', value: data.parecerRascunho, color: '#87CEEB' },
      { label: 'Ofício (Cumprido)', value: data.oficioCumprido, color: '#10b981' },
      { label: 'Ofício (Pendente)', value: data.oficioPendente, color: '#FBBF24' },
      { label: 'Ofício (Expirado)', value: data.oficioExpirado, color: '#EF4444' },
      { label: 'Ofício (Arquivado)', value: data.oficioArquivado, color: '#94A3B8' },
    ].filter(item => item.value > 0);

    return (
      <div className="bg-white p-4 rounded-xl shadow-2xl border border-slate-200 min-w-[260px] animate-in fade-in zoom-in duration-200">
        <p className="text-sm font-extrabold text-slate-900 uppercase tracking-wide mb-3 border-b border-slate-200 pb-2">
          {data.full || label}
        </p>
        <div className="space-y-2.5">
          {items.map((item, idx) => (
            <div key={idx} className="flex justify-between items-center gap-3">
              <div className="flex items-center gap-2">
                <div className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: item.color }}></div>
                <span className="text-xs font-semibold text-slate-700">{item.label}</span>
              </div>
              <div className="text-right tabular-nums">
                <span className="text-sm font-extrabold text-slate-900 block leading-none">{item.value}</span>
                <span className="text-xs text-slate-500 font-semibold">
                  {total > 0 ? ((item.value / total) * 100).toFixed(1) : "0.0"}%
                </span>
              </div>
            </div>
          ))}
          <div className="pt-2.5 border-t border-slate-200 flex justify-between items-center">
            <span className="text-xs font-bold text-slate-600 uppercase tracking-wider">Produção Total</span>
            <span className="text-base font-black text-emerald-700 tabular-nums">{total}</span>
          </div>
        </div>
      </div>
    );
  }
  return null;
};
