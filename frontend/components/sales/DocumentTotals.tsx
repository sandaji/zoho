// frontend/components/sales/DocumentTotals.tsx
'use client';

import React, { useEffect, useState } from 'react';
// useFormContext removed
import { Card, CardContent } from '../ui/card';
import { formatCurrency } from '@/lib/utils';
import { splitVat } from '@/lib/sales-calculator';

interface DocumentTotalsProps {
  form: any; // Simplified for now
}

export const DocumentTotals: React.FC<DocumentTotalsProps> = ({ form }) => {
  const [totals, setTotals] = useState({ subtotal: 0, discount: 0, tax: 0, total: 0 });
  const items = form.watch('items');

  useEffect(() => {
    const calculateTotals = () => {
      // Unit prices include VAT: take the VAT out for the subtotal.
      let subtotal = 0;
      let tax = 0;
      let gross = 0;
      for (const item of items) {
        const lineGross = Math.floor(item.quantity * item.unitPrice);
        const split = splitVat(lineGross, item.taxRate);
        subtotal += split.net;
        tax += split.tax;
        gross += lineGross;
      }
      const discount = items.reduce((acc: number, item: any) => acc + (item.discount || 0), 0);
      const total = gross - discount;
      setTotals({ subtotal, discount, tax, total });
    };

    if (items) {
      calculateTotals();
    }
  }, [items]);

  return (
    <div className="flex justify-end">
      <Card className="w-full border-border bg-card shadow-sm md:w-[360px]">
        <CardContent className="space-y-3 pt-4">
          <div className="flex justify-between text-sm">
            <span className="text-muted-foreground">Subtotal (excl. VAT)</span>
            <span className="font-medium tabular-nums">{formatCurrency(totals.subtotal)}</span>
          </div>
          <div className="flex justify-between text-sm">
            <span className="text-muted-foreground">VAT</span>
            <span className="font-medium tabular-nums">{formatCurrency(totals.tax)}</span>
          </div>
          <div className="flex justify-between text-sm">
            <span className="text-muted-foreground">Discount</span>
            <span className="font-medium tabular-nums">
              {formatCurrency(totals.discount > 0 ? -Math.abs(totals.discount) : 0)}
            </span>
          </div>
          <div className="flex justify-between rounded-md bg-primary px-3 py-3 text-primary-foreground">
            <span className="font-semibold">Grand Total</span>
            <span className="text-lg font-bold tabular-nums">{formatCurrency(totals.total)}</span>
          </div>
        </CardContent>
      </Card>
    </div>
  );
};
