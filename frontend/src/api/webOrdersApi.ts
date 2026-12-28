import api from '../utils/api';

export interface WebOrderItem {
  id: string;
  product_name: string;
  quantity: number;
  unit_price: number;
  line_total: number;
  variant_labels?: string[] | null;
  uploaded_file_url?: string | null;
  custom_design_data?: unknown;
}

export interface WebOrder {
  id: string;
  order_number: string;
  created_at: string | null;
  status: string;
  payment_method: string;
  payment_status: string;
  delivery_method: string;
  subtotal: number;
  discount_amount: number;
  shipping_fee: number;
  total: number;
  customer_name: string | null;
  customer_email: string | null;
  customer_phone: string | null;
  address: { full_name: string; phone: string; line1: string; line2?: string | null; city: string; state: string; pincode: string } | null;
  items: WebOrderItem[];
  billing_state: 'new' | 'entered' | 'ignored';
  quotation_id: number | null;
  handled_by: string | null;
}

export interface WebOrderList {
  configured: boolean;
  orders: WebOrder[];
}

export const webAddressLine = (order: WebOrder): string => {
  const a = order.address;
  return a ? [a.line1, a.line2, a.city, a.state, a.pincode].filter(Boolean).join(', ') : '';
};

export const webItemLine = (item: WebOrderItem): string =>
  `${item.quantity} × ${item.product_name}${item.variant_labels?.length ? ` (${item.variant_labels.join(', ')})` : ''}`;

export const webOrdersApi = {
  list: async (): Promise<WebOrderList> => (await api.get('/web-orders/')).data,
  newCount: async (): Promise<number> => (await api.get('/web-orders/new-count')).data.count,
  setState: async (id: string, data: { state: WebOrder['billing_state']; order_number: string; quotation_id?: number | null }): Promise<void> => {
    await api.put(`/web-orders/${id}/state`, data);
  },
};
