import { useEffect, useState } from 'react';
import { ArrowLeft, MessageCircle, Printer, Settings, Trash2 } from 'lucide-react';
import type { CompanyProfile, Invoice } from '../types/models';
import { formatFixedAmount, formatInvoiceDate } from '../utils/calculations';
import { BrandLogo } from './BrandLogo';
import { WhatsAppShareModal } from './WhatsAppShareModal';

interface InvoicePrintViewProps {
  invoice: Invoice;
  company: CompanyProfile;
  onBack: () => void;
  onEditCompany: () => void;
  onDelete: (invoice: Invoice) => void;
}

export function InvoicePrintView({
  invoice,
  company,
  onBack,
  onEditCompany,
  onDelete,
}: InvoicePrintViewProps) {
  const [letterheadError, setLetterheadError] = useState(false);
  const [shareModalOpen, setShareModalOpen] = useState(false);

  useEffect(() => {
    setLetterheadError(false);
  }, [company.letterheadDataUrl]);

  const handlePrint = () => {
    window.print();
  };

  const showLetterhead = Boolean(company.letterheadDataUrl) && !letterheadError;

  return (
    <div className="space-y-5">
      {/* Screen Action Bar */}
      <div className="no-print flex flex-col gap-3 border-b border-slate-200 pb-4 sm:flex-row sm:items-center sm:justify-between dark:border-slate-800">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            All Invoices
          </button>
          <span className="font-mono text-sm font-medium text-slate-600 dark:text-slate-400">
            Inv No. {invoice.invoiceNo}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onEditCompany}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <Settings className="h-4 w-4" aria-hidden="true" />
            Edit Header / Signatures
          </button>
          <button
            type="button"
            onClick={() => onDelete(invoice)}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-red-700 hover:bg-red-50 whitespace-nowrap dark:border-slate-700 dark:bg-slate-900 dark:text-red-400 dark:hover:bg-red-950/50"
          >
            <Trash2 className="h-4 w-4" aria-hidden="true" />
            Delete
          </button>
          <button
            type="button"
            onClick={() => setShareModalOpen(true)}
            className="inline-flex items-center gap-2 rounded-md bg-emerald-700 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-800 whitespace-nowrap dark:bg-emerald-600 dark:hover:bg-emerald-500"
          >
            <MessageCircle className="h-4 w-4" aria-hidden="true" />
            Share on WhatsApp
          </button>
          <button
            type="button"
            onClick={handlePrint}
            className="inline-flex items-center gap-2 rounded-md bg-blue-700 px-4 py-2 text-sm font-medium text-white hover:bg-blue-800 whitespace-nowrap dark:bg-blue-600 dark:hover:bg-blue-500"
          >
            <Printer className="h-4 w-4" aria-hidden="true" />
            Print / Save as PDF
          </button>
        </div>
      </div>

      {/* Exact A4 Printable Invoice Sheet matching H.M TRADERS format */}
      <article
        aria-label={`Invoice ${invoice.invoiceNo}`}
        className="print-sheet mx-auto flex min-h-[1080px] max-w-[820px] flex-col rounded-sm border border-slate-300 bg-white px-8 py-6 text-black shadow-xs sm:px-10 sm:py-7 dark:border-slate-700"
      >
        {/* Top Letterhead Banner */}
        <header className="w-full">
          {showLetterhead ? (
            <img
              src={company.letterheadDataUrl!}
              alt={`${company.name} — ${company.tagline}`}
              referrerPolicy="no-referrer"
              onError={() => setLetterheadError(true)}
              className="block h-auto w-full object-contain"
            />
          ) : (
            <div className="border-b-[3px] border-black pb-3">
              <div className="flex items-center justify-between gap-4">
                <div className="flex items-center gap-3">
                  <BrandLogo logoDataUrl={company.logoDataUrl} size="lg" />
                  <div>
                    <div className="text-xs text-black">{company.address}</div>
                    <div className="font-mono text-xs text-black">{company.phones}</div>
                    {company.email && <div className="text-xs text-black">{company.email}</div>}
                  </div>
                </div>
                <h1 className="font-display text-4xl font-extrabold tracking-tight text-[#6D1B18]">
                  {company.name}
                </h1>
              </div>
              <p className="mt-2 text-center text-base font-bold text-black">{company.tagline}</p>
            </div>
          )}
        </header>

        {/* Invoice Title, Customer Name, and Right-Aligned Meta Fields */}
        <section className="mt-7 flex flex-col gap-4 sm:flex-row sm:items-start">
          <div className="sm:w-[64%]">
            <h2 className="text-[22px] font-normal leading-tight text-black">Invoice</h2>
            <p className="mt-1.5 text-[13px] font-bold text-black">{invoice.customerName}</p>
          </div>

          <div className="space-y-0.5 text-[13px] leading-[1.45] text-black sm:w-[36%] sm:pt-6">
            <div>
              <span className="font-bold">Inv No.</span>{' '}
              <span className="tabular-nums">{invoice.invoiceNo}</span>
            </div>
            <div>
              <span className="font-bold">Date</span>{' '}
              <span className="tabular-nums">{formatInvoiceDate(invoice.date)}</span>
            </div>
            <div>
              <span className="font-bold">Term Days</span>{' '}
              <span className="tabular-nums">{invoice.termsDays}</span>
            </div>
            <div>
              <span className="font-bold">Due Date</span>{' '}
              <span className="tabular-nums">{formatInvoiceDate(invoice.dueDate)}</span>
            </div>
            <div>
              <span className="font-bold">Account No</span>{' '}
              <span className="tabular-nums">{invoice.customerAccountNo || '—'}</span>
            </div>
          </div>
        </section>

        {/* Exact Grid-Bordered Line Items Table */}
        <section className="mt-4 overflow-x-auto">
          <table className="w-full min-w-[580px] border-collapse border border-black text-[13px] text-black">
            <thead>
              <tr className="bg-white text-black">
                <th className="w-[7.5%] border border-black px-2 py-1.5 text-left font-bold whitespace-nowrap">
                  SrNo
                </th>
                <th className="w-[36.5%] border border-black px-2 py-1.5 text-left font-bold">
                  Product Name
                </th>
                <th className="w-[12%] border border-black px-2 py-1.5 text-right font-bold whitespace-nowrap">
                  Quantity
                </th>
                <th className="w-[10%] border border-black px-2 py-1.5 text-right font-bold whitespace-nowrap">
                  Rate
                </th>
                <th className="w-[9%] border border-black px-2 py-1.5 text-right font-bold whitespace-nowrap">
                  Dis %
                </th>
                <th className="w-[11.5%] border border-black px-2 py-1.5 text-right font-bold whitespace-nowrap">
                  Discount
                </th>
                <th className="w-[13.5%] border border-black px-2 py-1.5 text-right font-bold whitespace-nowrap">
                  Amount
                </th>
              </tr>
            </thead>
            <tbody>
              {invoice.items.map((item, idx) => {
                const showUrduInline =
                  Boolean(item.urduName) && !item.productName.includes(item.urduName);
                return (
                  <tr key={item.id}>
                    <td className="border border-black px-2 py-1.5 text-left tabular-nums">
                      {idx + 1}
                    </td>
                    <td className="border border-black px-2 py-1.5 text-left">
                      <span>{item.productName}</span>
                      {showUrduInline && (
                        <>
                          {' '}
                          <span dir="rtl" lang="ur" className="inline-block leading-tight">
                            {item.urduName}
                          </span>
                        </>
                      )}
                    </td>
                    <td className="border border-black px-2 py-1.5 text-right tabular-nums">
                      {item.quantity}
                    </td>
                    <td className="border border-black px-2 py-1.5 text-right tabular-nums">
                      {item.rate}
                    </td>
                    <td className="border border-black px-2 py-1.5 text-right tabular-nums">
                      {item.discountPercent > 0 ? `${item.discountPercent}%` : ''}
                    </td>
                    <td className="border border-black px-2 py-1.5 text-right tabular-nums">
                      {formatFixedAmount(item.discount)}
                    </td>
                    <td className="border border-black px-2 py-1.5 text-right tabular-nums">
                      {formatFixedAmount(item.amount)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </section>

        {/* Sub Total, Total & Total in Words matching exact PDF spacing & rules */}
        <section className="print-break-inside-avoid mt-5">
          <div className="ml-auto w-full sm:w-[68%]">
            <div className="grid grid-cols-[1fr_auto] items-baseline gap-6 pb-1.5 text-[13px] text-black">
              <span className="text-right pr-6">Sub Total:</span>
              <span className="min-w-[115px] text-right tabular-nums">
                {formatFixedAmount(invoice.subTotal)}
              </span>
            </div>

            {invoice.totalDiscount > 0 && (
              <div className="grid grid-cols-[1fr_auto] items-baseline gap-6 pb-1.5 text-[13px] text-black">
                <span className="text-right pr-6">Discount:</span>
                <span className="min-w-[115px] text-right tabular-nums">
                  -{formatFixedAmount(invoice.totalDiscount)}
                </span>
              </div>
            )}

            <div className="border-t border-slate-400" />

            <div className="grid grid-cols-[1fr_auto] items-baseline gap-6 py-1.5 text-[17px] font-bold text-black">
              <span className="text-right pr-6">Total:</span>
              <span className="min-w-[115px] text-right tabular-nums whitespace-nowrap">
                Rs. {formatFixedAmount(invoice.total)}
              </span>
            </div>

            <div className="border-t border-slate-400" />
          </div>

          <p className="mt-2 text-[13px] leading-relaxed text-black">
            <span className="font-bold mr-2">Total in Words</span>
            <span>{invoice.totalInWords}</span>
          </p>

          {invoice.notes && (
            <p className="mt-2 text-[12px] text-slate-700">
              <span className="font-semibold text-black mr-1.5">Remarks:</span>
              {invoice.notes}
            </p>
          )}
        </section>

        {/* Signature Lines matching exact PDF layout */}
        <section className="print-break-inside-avoid mt-16">
          <div className="grid grid-cols-2 gap-10">
            <div>
              <div className="min-h-[22px] pb-1 text-center text-[13px] font-bold uppercase tracking-wide text-black">
                {company.preparedByName}
              </div>
              <div className="border-t border-black pt-1 text-center text-[13px] font-bold text-black">
                {company.preparedByLabel}
              </div>
            </div>

            <div>
              <div className="min-h-[22px] pb-1 text-center text-[13px] font-bold uppercase tracking-wide text-black">
                {company.approvedByName}
              </div>
              <div className="border-t border-black pt-1 text-center text-[13px] font-bold text-black">
                {company.approvedByLabel}
              </div>
            </div>
          </div>

          <div className="mt-8 border-t border-black" />
        </section>

        {/* Bottom-right Page 1 footer */}
        <footer className="mt-auto pt-12 text-right text-[12px] text-black">
          Page 1
        </footer>
      </article>

      <WhatsAppShareModal
        open={shareModalOpen}
        invoice={invoice}
        company={company}
        onClose={() => setShareModalOpen(false)}
        onPrintPdf={handlePrint}
      />
    </div>
  );
}
