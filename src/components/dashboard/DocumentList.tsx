import React from 'react';
import { Edit, Eye, Trash2 } from 'lucide-react';
import { AppDocument } from '../../contexts/DataContext';

interface DocumentListProps {
  documents: AppDocument[];
  handleEdit: (item: AppDocument) => void;
  handleDelete: (id: string, item: AppDocument) => void;
  canEdit?: boolean;
  canDelete?: boolean;
}

export const DocumentList = React.memo<DocumentListProps>(({ documents, handleEdit, handleDelete, canEdit = true, canDelete = false }) => {
  return (
    <div className="bg-white rounded-2xl shadow-sm border border-slate-200 overflow-hidden">
      <div className="p-4 md:p-6 border-b border-slate-200 bg-slate-50 flex justify-between items-center gap-3">
        <h3 className="text-base md:text-lg font-extrabold text-slate-900 tracking-tight">Listagem de Documentos</h3>
        <span className="text-xs font-bold text-slate-600 uppercase tracking-wider bg-white px-3 py-1 rounded-lg border border-slate-200 tabular-nums">
          {documents.length} Itens
        </span>
      </div>
      
      {/* Mobile View: Cards */}
      <div className="md:hidden divide-y divide-slate-200">
        {documents.map((item) => (
          <div key={item.id} className="p-4 space-y-3">
            <div className="flex justify-between items-center gap-2">
              <span className={`px-2.5 py-1 rounded-md text-xs font-bold uppercase tracking-wide ${
                item.tipo_documento?.startsWith('Parecer') ? 'bg-[#0000CD] text-white' : 
                (item.tipo_documento === 'Ofício de Pendências' || item.tipo_documento === '1° Oficio de Pendencias' || item.tipo_documento === '2° Oficio de Pendencias' || item.tipo_documento === 'Oficio Geral') ? 'bg-amber-100 text-amber-900 border border-amber-300' :
                'bg-[#7B3FE4] text-white'
              }`}>
                {item.tipo_documento?.startsWith('Parecer') ? 'Parecer' : 
                 item.tipo_documento === 'Notificação' ? 'Notificação' : 'Ofício'}
              </span>
              <div className="flex gap-1.5">
                <button onClick={() => handleEdit(item)} className="min-w-[38px] min-h-[38px] flex items-center justify-center text-slate-600 hover:text-blue-700 bg-slate-50 border border-slate-200 rounded-lg cursor-pointer" title={canEdit ? 'Editar' : 'Visualizar'} aria-label={canEdit ? 'Editar' : 'Visualizar'}>
                  {canEdit ? <Edit size={16} /> : <Eye size={16} />}
                </button>
                {canDelete && (
                  <button onClick={() => item.id && handleDelete(item.id, item)} className="min-w-[38px] min-h-[38px] flex items-center justify-center text-slate-600 hover:text-rose-700 bg-slate-50 border border-slate-200 rounded-lg cursor-pointer" title="Excluir" aria-label="Excluir"><Trash2 size={16} /></button>
                )}
              </div>
            </div>
            <div>
              <p className="text-xs font-bold text-slate-500 uppercase tracking-wider mb-0.5">Protocolo / Interessado</p>
              <p className="text-sm font-bold text-slate-900">{(item as any).processo || (item as any).protocolo || '-'}</p>
              <p className="text-sm text-slate-700 line-clamp-2">{(item as any).identificacaoEmpreendedor || (item as any).razaoSocial || (item as any).interessado || (item as any).empreendedorNome}</p>
            </div>
            <div className="flex justify-between items-end gap-3">
              <div>
                <p className="text-xs font-bold text-slate-500 uppercase tracking-wider mb-0.5">Analista / Data</p>
                <p className="text-sm font-semibold text-slate-800">{(item as any).analistas?.[0] || (item as any).analista || 'S/A'}</p>
                <p className="text-xs text-slate-600 tabular-nums">{(item.updated_at || item.created_at || item.data) ? new Date(item.updated_at || item.created_at || item.data!).toLocaleDateString('pt-BR') : '-'}</p>
              </div>
              <div>
                {(item.tipo_documento === 'Ofício de Pendências' || item.tipo_documento === '1° Oficio de Pendencias' || item.tipo_documento === '2° Oficio de Pendencias' || item.tipo_documento === 'Oficio Geral') ? (
                  <div className="flex items-center gap-1.5 bg-slate-50 px-2.5 py-1 rounded-lg border border-slate-200">
                    <div className={`w-2 h-2 rounded-full ${
                      (item as any).situacaoCumprimento === 'Pendente / Em aberto' ? 'bg-amber-500' :
                      (item as any).situacaoCumprimento === 'Cumprido' ? 'bg-emerald-600' :
                      (item as any).situacaoCumprimento === 'Não cumprido no prazo' ? 'bg-rose-600' :
                      (item as any).situacaoCumprimento === 'Arquivado' ? 'bg-slate-500' : 'bg-slate-300'
                    }`}></div>
                    <span className="text-xs font-bold text-slate-700">
                      {(item as any).situacaoCumprimento || 'Pendente'}
                    </span>
                  </div>
                ) : (
                  <span className={`px-2.5 py-1 rounded-lg text-xs font-bold uppercase tracking-wide ${
                    item.status === 'Concluído' ? 'bg-emerald-600 text-white shadow-xs' : 'bg-slate-100 text-slate-700 border border-slate-200'
                  }`}>
                    {item.status}
                  </span>
                )}
              </div>
            </div>
          </div>
        ))}
        {documents.length === 0 && (
          <div className="p-8 text-center text-slate-600 text-sm font-medium italic">
            Nenhum documento encontrado com os filtros aplicados.
          </div>
        )}
      </div>

      {/* Desktop View: Table */}
      <div className="hidden md:block overflow-x-auto">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="bg-slate-50 border-b border-slate-200">
              <th className="px-5 py-3.5 text-xs font-bold text-slate-600 uppercase tracking-wider">Tipo</th>
              <th className="px-5 py-3.5 text-xs font-bold text-slate-600 uppercase tracking-wider">Protocolo / Interessado</th>
              <th className="px-5 py-3.5 text-xs font-bold text-slate-600 uppercase tracking-wider text-center">Analista</th>
              <th className="px-5 py-3.5 text-xs font-bold text-slate-600 uppercase tracking-wider text-center">Data</th>
              <th className="px-5 py-3.5 text-xs font-bold text-slate-600 uppercase tracking-wider text-center">Status</th>
              <th className="px-5 py-3.5 text-xs font-bold text-slate-600 uppercase tracking-wider text-right">Ações</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200/80">
            {documents.map((item) => (
              <tr key={item.id} className="hover:bg-slate-50 transition-colors group">
                <td className="px-5 py-4 align-middle">
                  <span className={`inline-block px-2.5 py-1 rounded-md text-xs font-bold uppercase tracking-wide whitespace-nowrap ${
                    item.tipo_documento?.startsWith('Parecer') ? 'bg-[#0000CD] text-white' : 
                    (item.tipo_documento === 'Ofício de Pendências' || item.tipo_documento === '1° Oficio de Pendencias' || item.tipo_documento === '2° Oficio de Pendencias' || item.tipo_documento === 'Oficio Geral') ? 'bg-amber-100 text-amber-900 border border-amber-300' :
                    'bg-[#7B3FE4] text-white'
                  }`}>
                    {item.tipo_documento?.startsWith('Parecer') ? 'Parecer' : 
                     item.tipo_documento === 'Notificação' ? 'Notificação' : 'Ofício'}
                  </span>
                </td>
                <td className="px-5 py-4 align-middle">
                  <div className="flex flex-col">
                    <span className="text-sm font-bold text-slate-900 tracking-tight">{(item as any).processo || (item as any).protocolo || '-'}</span>
                    <span className="text-sm text-slate-600 font-medium line-clamp-1">{(item as any).identificacaoEmpreendedor || (item as any).razaoSocial || (item as any).interessado || (item as any).empreendedorNome}</span>
                  </div>
                </td>
                <td className="px-5 py-4 text-center align-middle">
                  <span className="text-sm font-semibold text-slate-700">{(item as any).analistas?.[0] || (item as any).analista || 'S/A'}</span>
                </td>
                <td className="px-5 py-4 text-center align-middle">
                  <span className="text-sm font-mono tabular-nums text-slate-600 whitespace-nowrap">{(item.updated_at || item.created_at || item.data) ? new Date(item.updated_at || item.created_at || item.data!).toLocaleDateString('pt-BR') : '-'}</span>
                </td>
                <td className="px-5 py-4 text-center align-middle">
                  {(item.tipo_documento === 'Ofício de Pendências' || item.tipo_documento === '1° Oficio de Pendencias' || item.tipo_documento === '2° Oficio de Pendencias' || item.tipo_documento === 'Oficio Geral') ? (
                    <div className="inline-flex items-center gap-2 bg-slate-50 px-2.5 py-1 rounded-lg border border-slate-200 whitespace-nowrap">
                      <div className={`w-2 h-2 rounded-full ${
                        (item as any).situacaoCumprimento === 'Pendente / Em aberto' ? 'bg-amber-500' :
                        (item as any).situacaoCumprimento === 'Cumprido' ? 'bg-emerald-600' :
                        (item as any).situacaoCumprimento === 'Não cumprido no prazo' ? 'bg-rose-600' :
                        (item as any).situacaoCumprimento === 'Arquivado' ? 'bg-slate-500' : 'bg-slate-300'
                      }`}></div>
                      <span className="text-xs font-bold text-slate-700">
                        {(item as any).situacaoCumprimento || 'Pendente'}
                      </span>
                    </div>
                  ) : (
                    <span className={`inline-block px-2.5 py-1 rounded-lg text-xs font-bold uppercase tracking-wide whitespace-nowrap ${
                      item.status === 'Concluído' ? 'bg-emerald-600 text-white shadow-xs' : 'bg-slate-100 text-slate-700 border border-slate-200'
                    }`}>
                      {item.status}
                    </span>
                  )}
                </td>
                <td className="px-5 py-4 text-right align-middle">
                  <div className="flex justify-end gap-2">
                    <button onClick={() => handleEdit(item)} className="min-w-[36px] min-h-[36px] flex items-center justify-center text-slate-600 hover:text-blue-700 hover:bg-blue-50 bg-white border border-slate-200 rounded-lg shadow-2xs transition-colors cursor-pointer" title={canEdit ? 'Editar' : 'Visualizar'} aria-label={canEdit ? 'Editar' : 'Visualizar'}>
                      {canEdit ? <Edit size={15} /> : <Eye size={15} />}
                    </button>
                    {canDelete && (
                      <button onClick={() => item.id && handleDelete(item.id, item)} className="min-w-[36px] min-h-[36px] flex items-center justify-center text-slate-600 hover:text-rose-700 hover:bg-rose-50 bg-white border border-slate-200 rounded-lg shadow-2xs transition-colors cursor-pointer" title="Excluir" aria-label="Excluir"><Trash2 size={15} /></button>
                    )}
                  </div>
                </td>
              </tr>
            ))}
            {documents.length === 0 && (
              <tr>
                <td colSpan={6} className="px-6 py-12 text-center text-slate-600 text-sm font-medium italic">
                  Nenhum documento encontrado com os filtros aplicados.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
});
