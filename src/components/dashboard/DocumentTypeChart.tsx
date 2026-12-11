import React from 'react';
import { ResponsiveContainer, PieChart, Pie, Cell, Tooltip } from 'recharts';

interface DocumentTypeChartProps {
  data: any[];
  totalDocuments: number;
}

export const DocumentTypeChart = React.memo<DocumentTypeChartProps>(({ data, totalDocuments }) => {
  return (
    <div className="lg:col-span-1 bg-white p-5 md:p-6 rounded-2xl shadow-sm border border-slate-200 flex flex-col">
      <h3 className="font-extrabold text-slate-900 text-sm uppercase tracking-wider mb-6">Tipos de Documentos</h3>
      <div className="flex-1 min-h-[250px] sm:min-h-[300px] relative">
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Pie
              data={data}
              cx="50%"
              cy="50%"
              innerRadius={70}
              outerRadius={90}
              paddingAngle={5}
              dataKey="value"
            >
              {data.map((entry: any, index: number) => (
                <Cell key={`cell-${index}`} fill={entry.color} stroke="none" />
              ))}
            </Pie>
            <Tooltip 
              contentStyle={{ borderRadius: '12px', border: '1px solid #e2e8f0', boxShadow: '0 10px 15px -3px rgb(0 0 0 / 0.1)', padding: '12px' }}
              itemStyle={{ fontSize: '13px', fontWeight: 'bold' }}
            />
          </PieChart>
        </ResponsiveContainer>
        <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
          <span className="text-4xl font-black text-slate-900 leading-none tabular-nums">{totalDocuments}</span>
          <span className="text-xs font-bold text-slate-600 uppercase tracking-wider mt-1.5">Total</span>
        </div>
      </div>
      <div className="grid grid-cols-1 gap-2.5 mt-6">
        {data.map((item: any, idx: number) => (
          <div key={idx} className="flex items-center justify-between p-3 rounded-xl bg-slate-50 border border-slate-200/80 hover:bg-white hover:border-slate-300 transition-all">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-3 h-3 rounded-full shadow-xs shrink-0" style={{ backgroundColor: item.color }}></div>
              <span className="text-xs sm:text-sm font-bold text-slate-700 truncate">{item.name}</span>
            </div>
            <div className="flex items-center gap-2 shrink-0 tabular-nums">
              <span className="text-sm font-extrabold text-slate-900">{item.value}</span>
              <span className="text-xs font-semibold text-slate-600">({totalDocuments > 0 ? ((item.value / totalDocuments) * 100).toFixed(0) : 0}%)</span>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
});
