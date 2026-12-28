import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import {
  Alert, Box, Button, Chip, CircularProgress, Link, Paper, Stack, ToggleButton, ToggleButtonGroup, Typography,
} from '@mui/material';
import AddShoppingCartIcon from '@mui/icons-material/AddShoppingCart';
import WhatsAppIcon from '@mui/icons-material/WhatsApp';
import { webAddressLine, webItemLine, webOrdersApi, type WebOrder } from '../api/webOrdersApi';
import { getErrorMessage } from '../utils/api';

const money = (n: number) => `₹${n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const when = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString('en-IN', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '';

const STATE_CHIP: Record<WebOrder['billing_state'], { label: string; color: 'error' | 'success' | 'default' }> = {
  new: { label: 'New', color: 'error' },
  entered: { label: 'Entered in billing', color: 'success' },
  ignored: { label: 'Not needed', color: 'default' },
};

/** wa.me link to the customer's own number (10-digit Indian mobiles get the 91 in front). */
function whatsappLink(order: WebOrder): string | null {
  const digits = (order.customer_phone ?? '').replace(/\D/g, '').slice(-10);
  if (digits.length !== 10) return null;
  const text = `Hello ${order.customer_name ?? ''}, this is Sri Jayam Printers about your website order ${order.order_number}.`;
  return `https://wa.me/91${digits}?text=${encodeURIComponent(text)}`;
}

/**
 * Orders placed on www.printxz.in. "Take order" opens Start New Order with the customer filled in; the order is marked as
 * entered when the bill and job card are made.
 */
export default function WebsiteOrders() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [filter, setFilter] = useState<'new' | 'all'>('new');
  const query = useQuery({ queryKey: ['web-orders'], queryFn: webOrdersApi.list, refetchInterval: 60000 });

  const change = useMutation({
    mutationFn: ({ order, state }: { order: WebOrder; state: WebOrder['billing_state'] }) =>
      webOrdersApi.setState(order.id, { state, order_number: order.order_number, quotation_id: order.quotation_id }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['web-orders'] });
      queryClient.invalidateQueries({ queryKey: ['web-orders-count'] });
    },
  });

  const orders = query.data?.orders ?? [];
  const shown = filter === 'new' ? orders.filter((o) => o.billing_state === 'new') : orders;

  const takeOrder = (order: WebOrder) =>
    navigate('/dashboard', {
      state: {
        webOrder: {
          id: order.id,
          orderNumber: order.order_number,
          name: order.customer_name ?? order.address?.full_name ?? '',
          phone: order.customer_phone ?? '',
          email: order.customer_email ?? '',
          address: webAddressLine(order),
          total: order.total,
          items: order.items.map(webItemLine),
        },
      },
    });

  return (
    <Box sx={{ p: { xs: 1.5, md: 3 } }}>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 2, flexWrap: 'wrap', mb: 0.5 }}>
        <Typography variant="h4" sx={{ fontWeight: 'bold' }}>Website Orders</Typography>
        <ToggleButtonGroup size="small" exclusive value={filter} onChange={(_, v) => v && setFilter(v)}>
          <ToggleButton value="new">New ({orders.filter((o) => o.billing_state === 'new').length})</ToggleButton>
          <ToggleButton value="all">All ({orders.length})</ToggleButton>
        </ToggleButtonGroup>
      </Box>
      <Typography color="text.secondary" sx={{ mb: 2 }}>
        Orders placed by customers on www.printxz.in. The list refreshes every minute.
      </Typography>

      {query.isLoading && <CircularProgress />}
      {query.isError && <Alert severity="error">{getErrorMessage(query.error, 'Could not load the website orders.')}</Alert>}
      {query.data && !query.data.configured && <Alert severity="warning">The website is not connected to billing yet.</Alert>}
      {change.isError && <Alert severity="error" sx={{ mb: 1.5 }}>{getErrorMessage(change.error, 'Could not save.')}</Alert>}
      {query.data?.configured && shown.length === 0 && (
        <Alert severity="info">{filter === 'new' ? 'No new website orders.' : 'No website orders yet.'}</Alert>
      )}

      <Stack spacing={1.5}>
        {shown.map((order) => {
          const wa = whatsappLink(order);
          return (
            <Paper key={order.id} variant="outlined" sx={{ p: 2, borderRadius: 2 }} data-testid="web-order">
              <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap', alignItems: 'center', mb: 1 }}>
                <Typography variant="h6" sx={{ fontWeight: 800 }}>{order.order_number}</Typography>
                <Chip size="small" {...STATE_CHIP[order.billing_state]} />
                {order.status === 'cancelled' && <Chip size="small" color="warning" label="Cancelled on website" />}
                <Typography variant="body2" color="text.secondary">{when(order.created_at)}</Typography>
                <Typography variant="h6" sx={{ fontWeight: 800, ml: 'auto' }}>{money(order.total)}</Typography>
              </Box>

              <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', md: '1fr 1.4fr' }, gap: 2 }}>
                <Box>
                  <Typography sx={{ fontWeight: 700 }}>{order.customer_name}</Typography>
                  <Typography variant="body2">{order.customer_phone}</Typography>
                  <Typography variant="body2">{order.customer_email}</Typography>
                  <Typography variant="body2" color="text.secondary">{webAddressLine(order)}</Typography>
                </Box>
                <Box>
                  {order.items.map((item) => (
                    <Box key={item.id} sx={{ display: 'flex', gap: 1, justifyContent: 'space-between' }}>
                      <Box>
                        <Typography variant="body2">{webItemLine(item)}</Typography>
                        {item.uploaded_file_url && (
                          <Link variant="body2" href={item.uploaded_file_url} target="_blank" rel="noreferrer">Customer's design file</Link>
                        )}
                        {!item.uploaded_file_url && Boolean(item.custom_design_data) && (
                          <Typography variant="caption" color="text.secondary">Designed online (see the website Admin)</Typography>
                        )}
                      </Box>
                      <Typography variant="body2" sx={{ whiteSpace: 'nowrap' }}>{money(item.line_total)}</Typography>
                    </Box>
                  ))}
                  <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>
                    Delivery: {order.delivery_method.replace(/_/g, ' ')} ({money(order.shipping_fee)})
                    {order.discount_amount > 0 ? ` · Discount ${money(order.discount_amount)}` : ''}
                    {' · '}Payment: {order.payment_method.replace(/_/g, ' ')}, {order.payment_status}
                  </Typography>
                </Box>
              </Box>

              <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap', mt: 1.5, alignItems: 'center' }}>
                {order.billing_state === 'new' ? (
                  <>
                    <Button variant="contained" startIcon={<AddShoppingCartIcon />} onClick={() => takeOrder(order)}>Take order</Button>
                    <Button variant="outlined" disabled={change.isPending} onClick={() => change.mutate({ order, state: 'entered' })}>Already entered</Button>
                    <Button color="inherit" disabled={change.isPending} onClick={() => change.mutate({ order, state: 'ignored' })}>Not needed</Button>
                  </>
                ) : (
                  <>
                    <Button color="inherit" disabled={change.isPending} onClick={() => change.mutate({ order, state: 'new' })}>Move back to New</Button>
                    {order.handled_by && <Typography variant="body2" color="text.secondary">by {order.handled_by}</Typography>}
                  </>
                )}
                {wa && (
                  <Button sx={{ ml: 'auto' }} color="success" startIcon={<WhatsAppIcon />} href={wa} target="_blank" rel="noreferrer">
                    WhatsApp customer
                  </Button>
                )}
              </Box>
            </Paper>
          );
        })}
      </Stack>
    </Box>
  );
}
