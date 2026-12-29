import { useEffect, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useForm, useFieldArray, useWatch, Controller, FormProvider } from 'react-hook-form';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Autocomplete, Box, Typography, Paper, Button, TextField, Stack, Grid, Alert, ToggleButton, ToggleButtonGroup,
  Chip, Collapse, IconButton, InputAdornment, Link, Tooltip,
} from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import UndoIcon from '@mui/icons-material/Undo';
import OpenInNewIcon from '@mui/icons-material/OpenInNew';
import PriorityHighIcon from '@mui/icons-material/PriorityHigh';
import { useAuth } from '../context/AuthContext';
import { quotationsApi } from '../api/quotationsApi';
import { invoicesApi } from '../api/invoicesApi';
import { getErrorMessage } from '../utils/api';
import { customersApi } from '../api/customersApi';
import { taxesApi } from '../api/taxesApi';
import type { DiscountType, ProofSlot, QuotationCreateInput, QuotationItemInput, QuotationPreview } from '../types/quotations';
import type { Customer, CustomerInput } from '../types/customers';
import EntitySelect from '../components/pickers/EntitySelect';
import OrderLine from '../components/quotations/OrderLine';
import { productCategoriesApi } from '../api/productsApi';
import { useServiceOptions } from '../hooks/useServiceOptions';
import CustomerHistoryPanel from '../components/quotations/CustomerHistoryPanel';
import PricePanel from '../components/quotations/PricePanel';
import PaymentDetailsFields, { detailsPayload, emptyPaymentDetails, type PaymentDetails } from '../components/PaymentDetailsFields';
import { paymentProofApi } from '../api/extraApi';
import { webItemLine, webOrdersApi } from '../api/webOrdersApi';

const emptyItem: QuotationItemInput = {
  product_id: 0,
  quantity: 1,
  selected_options: [],
  extra_charge_ids: [],
};

const emptyContact = { phone: '', email: '', address: '' };

const formatDay = (d?: string | null) =>
  d ? new Date(`${d}T00:00`).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : '—';

// Screen-only fields (the answers of the required-extras dropdowns) are never sent to the server.
const sendable = ({ extras_choices: _choices, ...item }: QuotationItemInput): QuotationItemInput => item;
// the live price leaves out a custom charge whose name is not typed yet (the server would refuse it while the counter is still typing)
const previewable = (item: QuotationItemInput): QuotationItemInput => ({
  ...sendable(item),
  custom_charges: (item.custom_charges ?? []).filter((c) => (c.label ?? '').trim().length > 0),
});

// Errors thrown by our own code carry a message; server errors carry response.data.detail.
const errorText = (err: unknown, fallback: string) =>
  err instanceof Error && !(err as { response?: unknown }).response ? err.message : getErrorMessage(err, fallback);

export default function QuotationCreate() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [searchParams] = useSearchParams();

  // "Start New Order" lands here with quick=1: it skips the quotation stage and
  // goes straight to an invoice. A normal New Quotation stays on the Quotations page.
  const isQuick = searchParams.get('quick') === '1';
  const initialCustomerId = searchParams.get('customerId');
  // the order came from the website ("Take order"): it is marked as entered once it is made here
  const webOrderId = searchParams.get('webOrder');
  const webOrderNo = searchParams.get('webOrderNo') ?? '';
  const initialProductId = searchParams.get('productId');
  // Start New Order picks a service (category); the item/options are chosen on this screen.
  const serviceCategoryId = searchParams.get('categoryId') ? Number(searchParams.get('categoryId')) : null;
  // Bill Book, Letter Pad, ... are chosen as services of their own: this is the one picked
  const serviceDocumentId = searchParams.get('documentId') ? Number(searchParams.get('documentId')) : null;
  const initialProof1Date = searchParams.get('proof1Date');
  const initialProof1Time = searchParams.get('proof1Time');
  const initialProof2Date = searchParams.get('proof2Date');
  const initialProof2Time = searchParams.get('proof2Time');
  const initialMoreProofs: ProofSlot[] = (() => {
    try {
      const list = JSON.parse(searchParams.get('moreProofs') ?? '[]');
      return Array.isArray(list) ? list.filter((p) => p && p.date) : [];
    } catch {
      return [];
    }
  })();
  const isUrgent = searchParams.get('priority') === 'urgent';
  const { user } = useAuth();
  const withGstParam = searchParams.get('withGst');
  const initialWithGst = withGstParam === null ? true : withGstParam === '1';
  const initialDeliveryDate = searchParams.get('deliveryDate');
  const initialDeliveryTime = searchParams.get('deliveryTime');

  const methods = useForm<QuotationCreateInput>({
    defaultValues: {
      customer_id: initialCustomerId ? Number(initialCustomerId) : undefined,
      tax_id: null,
      notes: '',
      with_gst: initialWithGst,
      proof1_date: initialProof1Date || undefined,
      proof1_time: initialProof1Time || undefined,
      proof2_date: initialProof2Date || undefined,
      proof2_time: initialProof2Time || undefined,
      extra_proofs: initialMoreProofs,
      delivery_date: initialDeliveryDate || undefined,
      delivery_time: initialDeliveryTime || undefined,
      items: [initialProductId ? { ...emptyItem, product_id: Number(initialProductId) } : emptyItem],
    },
  });
  const { control, register, handleSubmit } = methods;
  const { fields, append, remove } = useFieldArray({ control, name: 'items' });
  const withGst = methods.watch('with_gst');

  // ---- discount on the whole order (taken off before GST) ----------------------------------------
  // ---- advance taken now + the day the balance will be paid ---------------------------------------
  const [advance, setAdvance] = useState('');
  const [advDetails, setAdvDetails] = useState<PaymentDetails>(emptyPaymentDetails());
  const [payBy, setPayBy] = useState('');
  const [advanceError, setAdvanceError] = useState<string | null>(null);
  const [discountType, setDiscountType] = useState<DiscountType | 'none'>('none');
  const [discountValue, setDiscountValue] = useState('');
  const discountNumber = Math.max(0, Number(discountValue) || 0);
  // the final amount typed by the counter (blank = the calculated total); the difference is kept as 'Round off / adjustment'
  const [finalText, setFinalText] = useState('');
  const finalNumber = finalText.trim() === '' || !(Number(finalText) >= 0) ? null : Number(finalText);
  const activeDiscount: { discount_type: DiscountType | null; discount_value: number } =
    discountType !== 'none' && discountNumber > 0
      ? { discount_type: discountType, discount_value: discountNumber }
      : { discount_type: null, discount_value: 0 };

  // ---- live price: the same calculation the saved order will use ----------------
  const watchedItems = useWatch({ control, name: 'items' });
  const watchedTaxId = useWatch({ control, name: 'tax_id' });
  const [preview, setPreview] = useState<QuotationPreview | null>(null);
  const previewTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    const lines = (watchedItems ?? []).map((it) => (it && it.product_id ? it : null));
    if (!lines.some(Boolean)) {
      setPreview(null);
      return;
    }
    if (previewTimer.current) clearTimeout(previewTimer.current);
    previewTimer.current = setTimeout(() => {
      // Keep line positions: an unpicked line is sent as nothing and shown as "not priced yet".
      const picked = lines.filter((l): l is QuotationItemInput => l !== null);
      quotationsApi
        .preview({ tax_id: watchedTaxId, with_gst: Boolean(withGst), ...activeDiscount, final_amount: finalNumber, items: picked.map(previewable) })
        .then((result) => {
          let k = 0;
          const items = lines.map((l) => (l ? result.items[k++] : { unit_price: 0, total_price: 0, priceable: false }));
          setPreview({ ...result, items });
        })
        .catch(() => setPreview(null));
    }, 300);
    return () => {
      if (previewTimer.current) clearTimeout(previewTimer.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [JSON.stringify(watchedItems), watchedTaxId, withGst, activeDiscount.discount_type, activeDiscount.discount_value, finalNumber]);
  const allPriced = Boolean(preview) && (preview?.items ?? []).every((i) => i.priceable);
  const gstAmount = withGst ? preview?.tax_amount ?? 0 : 0;
  const discountAmount = preview?.discount_amount ?? 0;
  const printingTotal = (preview?.items ?? []).reduce((sum, i) => sum + (i.print_charge ?? 0), 0);

  // ---- service -> item (step 2 of Start New Order) ----------------------------
  const categoriesQuery = useQuery({ queryKey: ['product-categories'], queryFn: productCategoriesApi.list });
  // what the customer asked for on the website, shown while the items are chosen
  const webOrdersQuery = useQuery({ queryKey: ['web-orders'], queryFn: webOrdersApi.list, enabled: Boolean(webOrderId) });
  const webOrderItems = webOrdersQuery.data?.orders.find((o) => o.id === webOrderId)?.items.map(webItemLine) ?? [];
  const serviceCategory = categoriesQuery.data?.find((c) => c.id === serviceCategoryId);
  const { services } = useServiceOptions();
  const serviceName = services.find((s) => s.documentOptionId != null && s.documentOptionId === serviceDocumentId)?.name ?? serviceCategory?.name;

  // ---- customer: pick an existing one OR type a brand-new name ----------------
  const [nameInput, setNameInput] = useState('');
  // Start New Order already captured the customer and dates, so the full details form stays folded away.
  const [showDetails, setShowDetails] = useState(false);
  const [selectedCustomer, setSelectedCustomer] = useState<Customer | null>(null);
  const [contact, setContact] = useState(emptyContact);

  // Start New Order already created / chose the customer: load it and show it.
  const quickCustomerQuery = useQuery({
    queryKey: ['customers', 'detail', initialCustomerId],
    queryFn: () => customersApi.get(Number(initialCustomerId)),
    enabled: isQuick && Boolean(initialCustomerId),
  });
  useEffect(() => {
    if (quickCustomerQuery.data) {
      setSelectedCustomer(quickCustomerQuery.data);
      setNameInput(quickCustomerQuery.data.name);
    }
  }, [quickCustomerQuery.data]);

  // Choosing an existing customer fills in their saved phone / email / address.
  useEffect(() => {
    if (selectedCustomer) {
      setContact({
        phone: selectedCustomer.phone ?? '',
        email: selectedCustomer.email ?? '',
        address: selectedCustomer.address ?? '',
      });
    }
  }, [selectedCustomer]);

  const term = nameInput.trim();
  const searchQuery = useQuery({
    queryKey: ['customer-name-search', term],
    queryFn: () => customersApi.search(term),
    enabled: !isQuick && term.length >= 1,
    staleTime: 30_000,
  });

  const createMutation = useMutation({
    mutationFn: async (data: QuotationCreateInput) => {
      let customerId: number;
      const phone = contact.phone.trim();
      const email = contact.email.trim();
      const address = contact.address.trim();

      if (selectedCustomer) {
        // Existing customer: save any phone / email / address change first.
        customerId = selectedCustomer.id;
        const changes: Partial<CustomerInput> = {};
        if ((selectedCustomer.phone ?? '') !== phone) changes.phone = phone || null;
        if ((selectedCustomer.email ?? '') !== email) changes.email = email || null;
        if ((selectedCustomer.address ?? '') !== address) changes.address = address || null;
        if (Object.keys(changes).length > 0) await customersApi.update(selectedCustomer.id, changes);
      } else {
        // New customer: create them from the typed name and contact details.
        const name = nameInput.trim();
        if (!name) throw new Error('Enter the customer name');
        if (phone) {
          const sameNumber = (await customersApi.search(phone)).find((c) => (c.phone ?? '').trim() === phone);
          if (sameNumber) {
            throw new Error(
              `This phone number already belongs to "${sameNumber.name}". Pick that customer from the name list instead.`,
            );
          }
        }
        const created = await customersApi.create({
          name,
          phone: phone || null,
          email: email || null,
          address: address || null,
        });
        customerId = created.id;
      }
      queryClient.invalidateQueries({ queryKey: ['customers'] });
      return quotationsApi.create({
        ...data, customer_id: customerId, is_order: isQuick, ...activeDiscount, final_amount: finalNumber,
        priority: isUrgent ? 'urgent' : undefined,
      });
    },
    onSuccess: async (quotation) => {
      queryClient.invalidateQueries({ queryKey: ['quotations'] });
      if (webOrderId) {
        try {
          await webOrdersApi.setState(webOrderId, { state: 'entered', order_number: webOrderNo, quotation_id: quotation.id });
        } catch {
          /* the order is made; it can be marked on the Website Orders page */
        }
        queryClient.invalidateQueries({ queryKey: ['web-orders'] });
        queryClient.invalidateQueries({ queryKey: ['web-orders-count'] });
      }
      if (isQuick) {
        await quotationsApi.convert(quotation.id);
        const invoice = await invoicesApi.createFromQuotation(quotation.id);
        const advanceNow = Math.max(0, Number(advance) || 0);
        try {
          if (advanceNow > 0) {
            const before = new Set(invoice.payments.map((x) => x.id));
            const paid = await invoicesApi.addPayment(invoice.id, { amount: Math.min(advanceNow, invoice.grand_total), ...detailsPayload(advDetails), is_advance: true });
            const made = paid.payments.find((x) => !before.has(x.id));
            if (made && advDetails.file) await paymentProofApi.upload('sale', made.id, advDetails.file);
          }
          if (payBy) await invoicesApi.setPayBy(invoice.id, payBy);
        } catch {
          /* the invoice and job card exist; the payment can be added again on the invoice page */
        }
        queryClient.invalidateQueries({ queryKey: ['invoice-dues'] });
        queryClient.invalidateQueries({ queryKey: ['job-cards'] });
        queryClient.invalidateQueries({ queryKey: ['invoices'] });
        navigate(`/invoices/${invoice.id}`);
      } else {
        // A quotation waits on the Quotations page until it is approved and invoiced from there.
        navigate('/quotations');
      }
    },
  });

  const calculatedTotal = Math.max(0, (preview?.subtotal ?? 0) - discountAmount + gstAmount);
  const orderTotal = Math.max(0, preview?.grand_total ?? calculatedTotal);
  const adjustmentAmount = preview?.adjustment_amount ?? 0;
  const advanceNumber = Math.max(0, Number(advance) || 0);
  const [dateError, setDateError] = useState<string | null>(null);
  const onSubmit = (data: QuotationCreateInput) => {
    // the delivery is on the last proof's day or later
    const proofDays = [data.proof1_date, data.proof2_date, ...(data.extra_proofs ?? []).map((p) => p.date)].filter(Boolean) as string[];
    const lastProof = proofDays.sort().pop();
    if (data.delivery_date && lastProof && data.delivery_date < lastProof) {
      setDateError(`The delivery date (${data.delivery_date.split('-').reverse().join('-')}) cannot be before the last proof date (${lastProof.split('-').reverse().join('-')}). Change it under "Edit details".`);
      setShowDetails(true);
      return;
    }
    setDateError(null);
    if (isQuick && advanceNumber > orderTotal + 0.009 && orderTotal > 0) {
      setAdvanceError(`The advance cannot be more than the order total (₹${orderTotal.toFixed(2)})`);
      return;
    }
    setAdvanceError(null);
    createMutation.mutate({
      ...data,
      // An unfilled <input type="date">/<input type="time"> registers as "" in
      // react-hook-form, not undefined — the backend rejects "" as an invalid
      // date, so these optional fields are normalized to undefined.
      proof1_date: data.proof1_date || undefined,
      proof1_time: data.proof1_time || undefined,
      proof2_date: data.proof2_date || undefined,
      proof2_time: data.proof2_time || undefined,
      extra_proofs: (data.extra_proofs ?? []).filter((p) => p.date).map((p) => ({ date: p.date, time: p.time || undefined })),
      delivery_date: data.delivery_date || undefined,
      delivery_time: data.delivery_time || undefined,
      estimated_delivery: data.estimated_delivery?.trim() || undefined,
      items: data.items.map((item) => sendable({ ...item, product_id: Number(item.product_id) })),
    });
  };

  return (
    <Box sx={{ p: 3 }}>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, flexWrap: 'wrap', mb: 0.5 }}>
        <Typography variant="h4" sx={{ fontWeight: 'bold' }}>
          {isQuick ? 'New Order: Invoice & Job Card' : 'New Quotation'}
        </Typography>
        {isQuick && isUrgent && (
          <Chip color="error" icon={<PriorityHighIcon />} label="URGENT" sx={{ fontWeight: 900, letterSpacing: 1 }} data-testid="urgent-chip" />
        )}
      </Box>
      <Typography color="text.secondary" sx={{ mb: 2.5 }}>
        {isQuick
          ? 'Choose the items below. Generating the order creates the invoice and the job card for production together.'
          : 'Prepare a price quote for the customer. It becomes an order when the customer approves.'}
      </Typography>
      {webOrderItems.length > 0 && (
        <Alert severity="info" sx={{ mb: 2 }} data-testid="web-order-items">
          <b>Website order {webOrderNo}</b> asked for: {webOrderItems.join('; ')}.
        </Alert>
      )}
      {isQuick && (
        <Paper variant="outlined" sx={{ p: 2, borderRadius: 2, mb: 2.5 }}>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, flexWrap: 'wrap' }}>
            <Typography sx={{ fontWeight: 800, color: '#1a237e', fontSize: '1.1rem' }}>{nameInput || 'Customer'}</Typography>
            <Chip size="small" color={withGst ? 'primary' : 'default'} label={withGst ? 'With GST' : 'Without GST'} sx={{ fontWeight: 700 }} />
            <Typography variant="body2" color="text.secondary">
              Proof 1: {formatDay(methods.watch('proof1_date'))}{methods.watch('proof1_time') ? `, ${methods.watch('proof1_time')}` : ''}
            </Typography>
            <Typography variant="body2" color="text.secondary">
              Delivery: {formatDay(methods.watch('delivery_date'))}{methods.watch('delivery_time') ? `, ${methods.watch('delivery_time')}` : ''}
            </Typography>
            {(methods.watch('extra_proofs') ?? []).length > 0 && (
              <Typography variant="body2" color="text.secondary" data-testid="extra-proofs-summary">
                More proofs: {(methods.watch('extra_proofs') ?? []).map((p) => `${formatDay(p.date)}${p.time ? ' ' + p.time : ''}`).join(' · ')}
              </Typography>
            )}
            <Button size="small" sx={{ ml: 'auto' }} onClick={() => setShowDetails((v) => !v)}>
              {showDetails ? 'Hide details' : 'Edit details'}
            </Button>
          </Box>
          <TextField label="Notes (optional)" fullWidth size="small" multiline minRows={1} maxRows={4} sx={{ mt: 1.5 }} {...register('notes')} />
        </Paper>
      )}

      {dateError && <Alert severity="error" sx={{ mb: 2 }} data-testid="date-error">{dateError}</Alert>}
      {createMutation.isError && (
        <Alert severity="error" sx={{ mb: 2 }}>
          {errorText(createMutation.error, 'Failed to create quotation')}
        </Alert>
      )}

      <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', lg: 'minmax(0, 1fr) 390px' }, gap: 3, alignItems: 'start' }}>
      <Box sx={{ minWidth: 0 }}>
      <FormProvider {...methods}>
        <form onSubmit={handleSubmit(onSubmit)}>
          <Collapse in={!isQuick || showDetails}>
          <Paper sx={{ p: 3, borderRadius: 2, mb: 3 }}>
            <Grid container spacing={2}>
              <Grid size={{ xs: 12, sm: 6 }}>
                {isQuick ? (
                  <TextField label="Customer" value={nameInput} fullWidth disabled />
                ) : (
                  <Autocomplete<Customer, false, false, true>
                    freeSolo
                    options={searchQuery.data ?? []}
                    filterOptions={(options) => options}
                    getOptionLabel={(option) => (typeof option === 'string' ? option : option.name)}
                    value={selectedCustomer}
                    inputValue={nameInput}
                    onInputChange={(_, value, reason) => {
                      setNameInput(value);
                      // Typing over an existing pick turns it into a new-customer entry.
                      if (reason === 'input' && selectedCustomer && value !== selectedCustomer.name) {
                        setSelectedCustomer(null);
                        setContact(emptyContact);
                      }
                    }}
                    onChange={(_, value) => {
                      if (value && typeof value !== 'string') setSelectedCustomer(value);
                      else if (!value) {
                        setSelectedCustomer(null);
                        setContact(emptyContact);
                      }
                    }}
                    renderOption={(props, option) => {
                      const { key, ...rest } = props as typeof props & { key: string };
                      return (
                        <li key={key} {...rest}>
                          {option.name}
                          {option.phone ? ` (${option.phone})` : ''}
                        </li>
                      );
                    }}
                    renderInput={(params) => (
                      <TextField
                        {...params}
                        label="Customer Name"
                        required
                        helperText={
                          selectedCustomer
                            ? 'Existing customer'
                            : term
                              ? 'New customer — will be added when you create the quotation'
                              : 'Type a new name, or pick an existing customer'
                        }
                      />
                    )}
                  />
                )}
              </Grid>
              <Grid size={{ xs: 12, sm: 6 }}>
                <TextField
                  label="Phone Number"
                  fullWidth
                  value={contact.phone}
                  onChange={(e) => setContact({ ...contact, phone: e.target.value })}
                />
              </Grid>
              <Grid size={{ xs: 12, sm: 6 }}>
                <TextField
                  label="Email ID"
                  type="email"
                  fullWidth
                  value={contact.email}
                  onChange={(e) => setContact({ ...contact, email: e.target.value })}
                />
              </Grid>
              <Grid size={{ xs: 12, sm: 6 }}>
                <Controller
                  name="with_gst"
                  control={control}
                  render={({ field }) => (
                    <ToggleButtonGroup
                      exclusive
                      fullWidth
                      color="primary"
                      sx={{ height: 56 }}
                      value={field.value ? 'gst' : 'cash'}
                      onChange={(_, value: 'gst' | 'cash' | null) => value && field.onChange(value === 'gst')}
                    >
                      <ToggleButton value="gst" sx={{ fontWeight: 700 }}>With GST</ToggleButton>
                      <ToggleButton value="cash" sx={{ fontWeight: 700 }}>Without GST</ToggleButton>
                    </ToggleButtonGroup>
                  )}
                />
              </Grid>
              <Grid size={{ xs: 12 }}>
                <TextField
                  label="Address"
                  fullWidth
                  multiline
                  rows={2}
                  value={contact.address}
                  onChange={(e) => setContact({ ...contact, address: e.target.value })}
                />
              </Grid>
              {withGst && (
                <Grid size={{ xs: 12, sm: 6 }}>
                  <Controller
                    name="tax_id"
                    control={control}
                    render={({ field }) => (
                      <EntitySelect
                        label="Tax (defaults to GST 18%)"
                        mode="list"
                        queryKey="tax-picker"
                        fetchOptions={taxesApi.list}
                        getOptionLabel={(t) => `${t.name} (${t.rate_percent}%)`}
                        value={field.value}
                        onChange={field.onChange}
                      />
                    )}
                  />
                </Grid>
              )}
              {isQuick ? (
                <>
                <Grid size={{ xs: 12, sm: 6 }}>
                  <TextField
                    label="Proof 1 Date"
                    type="date"
                    fullWidth
                    slotProps={{ inputLabel: { shrink: true } }}
                    {...register('proof1_date')}
                  />
                </Grid>
                <Grid size={{ xs: 12, sm: 6 }}>
                  <TextField
                    label="Proof 1 Time"
                    type="time"
                    fullWidth
                    slotProps={{ inputLabel: { shrink: true } }}
                    {...register('proof1_time')}
                  />
                </Grid>
                <Grid size={{ xs: 12, sm: 6 }}>
                  <TextField
                    label="Proof 2 Date (optional)"
                    type="date"
                    fullWidth
                    slotProps={{ inputLabel: { shrink: true } }}
                    {...register('proof2_date')}
                  />
                </Grid>
                <Grid size={{ xs: 12, sm: 6 }}>
                  <TextField
                    label="Proof 2 Time (optional)"
                    type="time"
                    fullWidth
                    slotProps={{ inputLabel: { shrink: true } }}
                    {...register('proof2_time')}
                  />
                </Grid>
                <Grid size={{ xs: 12, sm: 6 }}>
                  <TextField
                    label="Delivery Date"
                    type="date"
                    fullWidth
                    slotProps={{ inputLabel: { shrink: true } }}
                    {...register('delivery_date')}
                  />
                </Grid>
                <Grid size={{ xs: 12, sm: 6 }}>
                  <TextField
                    label="Delivery Time"
                    type="time"
                    fullWidth
                    slotProps={{ inputLabel: { shrink: true } }}
                    {...register('delivery_time')}
                  />
                </Grid>
                </>
              ) : (
                <Grid size={{ xs: 12 }}>
                  <TextField
                    label="Estimated delivery"
                    fullWidth
                    placeholder="e.g. 5 working days, or 12 Nov"
                    helperText="Free text - printed on the quotation"
                    {...register('estimated_delivery')}
                  />
                </Grid>
              )}
              {!isQuick && (
                <Grid size={{ xs: 12 }}>
                  <TextField label="Notes" fullWidth multiline rows={2} {...register('notes')} />
                </Grid>
              )}
            </Grid>
          </Paper>
          </Collapse>

          <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 2, flexWrap: 'wrap', mb: 2 }}>
            <Typography variant="h6" sx={{ fontWeight: 'bold' }}>
              {serviceName ? `${serviceName} - items` : 'Line Items'}
            </Typography>
            {user?.role === 'admin' ? (
              <Link
                href={serviceCategoryId ? `/pricing-setup?category=${serviceCategoryId}` : '/pricing-setup'}
                target="_blank" rel="noopener" underline="hover" data-testid="pricing-setup-link"
                sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.5, fontWeight: 600 }}
              >
                Check / change the prices in Pricing Setup <OpenInNewIcon sx={{ fontSize: 16 }} />
              </Link>
            ) : (
              <Tooltip title="Only the owner can change prices">
                <Typography variant="body2" color="text.secondary">Prices come from Pricing Setup</Typography>
              </Tooltip>
            )}
          </Box>

          {/* every item is built like the first one: its service decides the form (Bill Book guide, item picker, plain item) */}
          {fields.map((field, index) => (
            <OrderLine
              key={field.id}
              index={index}
              defaultServiceId={serviceCategoryId}
              defaultDocumentId={serviceDocumentId}
              serviceFixed={index === 0 && serviceCategoryId != null}
              onRemove={() => remove(index)}
              canRemove={fields.length > 1}
              previewItem={preview?.items[index]}
              showErrors={methods.formState.submitCount > 0}
            />
          ))}

          <Button startIcon={<AddIcon />} onClick={() => append(emptyItem)} sx={{ mb: 3 }}>
            Add Line Item
          </Button>

          {/* discount on the whole order */}
          <Paper variant="outlined" sx={{ p: 2, mb: 2, maxWidth: 560, ml: 'auto' }} data-testid="discount-box">
            <Typography variant="subtitle2" sx={{ fontWeight: 800, color: '#1a237e', mb: 1 }}>Discount (optional)</Typography>
            <Stack direction="row" spacing={1.5} sx={{ alignItems: 'center', flexWrap: 'wrap', rowGap: 1 }}>
              <ToggleButtonGroup
                exclusive size="small" color="primary" value={discountType}
                onChange={(_, v: DiscountType | 'none' | null) => { if (v) { setDiscountType(v); if (v === 'none') setDiscountValue(''); } }}
              >
                <ToggleButton value="none" data-testid="discount-none">No discount</ToggleButton>
                <ToggleButton value="percent" data-testid="discount-percent">Percentage %</ToggleButton>
                <ToggleButton value="amount" data-testid="discount-amount">Amount ₹</ToggleButton>
              </ToggleButtonGroup>
              {discountType !== 'none' && (
                <TextField
                  size="small" type="number" label={discountType === 'percent' ? 'Discount %' : 'Discount amount'}
                  value={discountValue} onChange={(e) => setDiscountValue(e.target.value)} sx={{ width: 170 }}
                  slotProps={{
                    input: { endAdornment: <InputAdornment position="end">{discountType === 'percent' ? '%' : '₹'}</InputAdornment> },
                    htmlInput: { min: 0, step: 'any', 'data-testid': 'discount-value' },
                  }}
                />
              )}
              <Typography variant="caption" color="text.secondary">Taken off the total before GST and shown on the bill.</Typography>
            </Stack>
          </Paper>

          {preview && (
            <Paper variant="outlined" sx={{ p: 2, mb: 3, maxWidth: 360, ml: 'auto' }} data-testid="order-total">
              <Stack spacing={0.5}>
                <Stack direction="row" sx={{ justifyContent: 'space-between' }}>
                  <Typography color="text.secondary">Subtotal</Typography>
                  <Typography>₹{preview.subtotal.toFixed(2)}</Typography>
                </Stack>
                {printingTotal > 0 && (
                  <Typography variant="caption" color="text.secondary" sx={{ textAlign: 'right' }}>
                    includes printing charge ₹{printingTotal.toFixed(2)}
                  </Typography>
                )}
                {discountAmount > 0 && (
                  <Stack direction="row" sx={{ justifyContent: 'space-between' }} data-testid="discount-row">
                    <Typography color="success.main" sx={{ fontWeight: 600 }}>
                      Discount{activeDiscount.discount_type === 'percent' ? ` (${activeDiscount.discount_value}%)` : ''}
                    </Typography>
                    <Typography color="success.main" sx={{ fontWeight: 600 }}>- ₹{discountAmount.toFixed(2)}</Typography>
                  </Stack>
                )}
                {withGst &&
                  (preview.tax_breakdown ?? []).map((row) => (
                    <Box key={`${row.hsn_code}-${row.rate}`}>
                      <Stack direction="row" sx={{ justifyContent: 'space-between' }}>
                        <Typography color="text.secondary">CGST {row.rate / 2}%{row.hsn_code ? ` (HSN ${row.hsn_code})` : ''}</Typography>
                        <Typography>₹{(row.tax / 2).toFixed(2)}</Typography>
                      </Stack>
                      <Stack direction="row" sx={{ justifyContent: 'space-between' }}>
                        <Typography color="text.secondary">SGST {row.rate / 2}%{row.hsn_code ? ` (HSN ${row.hsn_code})` : ''}</Typography>
                        <Typography>₹{(row.tax - row.tax / 2).toFixed(2)}</Typography>
                      </Stack>
                    </Box>
                  ))}
                {withGst && (
                  <Stack direction="row" sx={{ justifyContent: 'space-between' }}>
                    <Typography sx={{ fontWeight: 600 }}>Total GST</Typography>
                    <Typography sx={{ fontWeight: 600 }}>₹{gstAmount.toFixed(2)}</Typography>
                  </Stack>
                )}
                <Stack direction="row" sx={{ justifyContent: 'space-between', pt: 0.5, borderTop: '1px solid', borderColor: 'divider' }}>
                  <Typography sx={{ fontWeight: finalNumber == null ? 'bold' : 400 }} color={finalNumber == null ? 'text.primary' : 'text.secondary'}>
                    {finalNumber == null ? 'Total' : 'Calculated total'}
                  </Typography>
                  <Typography sx={{ fontWeight: finalNumber == null ? 'bold' : 400 }} data-testid="calculated-total">
                    ₹{calculatedTotal.toFixed(2)}
                  </Typography>
                </Stack>
                {/* the total can be changed: type the amount the customer will really be billed */}
                <Box sx={{ pt: 1 }} data-testid="final-amount-box">
                  <Box sx={{ display: 'flex', alignItems: 'flex-start', gap: 0.5 }}>
                    <TextField
                      size="small" type="number" fullWidth label="Final amount (optional)" placeholder={calculatedTotal.toFixed(2)}
                      value={finalText} onChange={(e) => { setFinalText(e.target.value); setAdvanceError(null); }}
                      error={finalText.trim() !== '' && finalNumber == null}
                      helperText={finalText.trim() !== '' && finalNumber == null ? 'Enter a valid amount' : 'Type to round off or agree a different total. Blank = the calculated total.'}
                      slotProps={{ input: { startAdornment: <InputAdornment position="start">₹</InputAdornment> }, htmlInput: { min: 0, step: 'any', 'data-testid': 'final-amount' } }}
                    />
                    <Tooltip title="Use the calculated total">
                      <span>
                        <IconButton aria-label="Reset final amount" disabled={finalText === ''} onClick={() => setFinalText('')} data-testid="final-amount-reset" sx={{ mt: 0.25 }}>
                          <UndoIcon />
                        </IconButton>
                      </span>
                    </Tooltip>
                  </Box>
                  {Math.abs(adjustmentAmount) > 0.004 && (
                    <>
                      <Stack direction="row" sx={{ justifyContent: 'space-between', pt: 0.5 }} data-testid="adjustment-row">
                        <Typography color="text.secondary">Round off / adjustment</Typography>
                        <Typography color={adjustmentAmount < 0 ? 'success.main' : 'text.primary'}>{adjustmentAmount > 0 ? '+' : '-'} ₹{Math.abs(adjustmentAmount).toFixed(2)}</Typography>
                      </Stack>
                      <Stack direction="row" sx={{ justifyContent: 'space-between', pt: 0.5 }}>
                        <Typography sx={{ fontWeight: 'bold' }}>Total</Typography>
                        <Typography sx={{ fontWeight: 'bold' }} data-testid="final-total">₹{orderTotal.toFixed(2)}</Typography>
                      </Stack>
                    </>
                  )}
                </Box>
                {!allPriced && (
                  <Typography variant="caption" color="warning.main">
                    Some lines are not priced yet — complete their options to include them.
                  </Typography>
                )}
              </Stack>
            </Paper>
          )}

          {isQuick && (
            <Paper variant="outlined" sx={{ p: 2, mb: 2, maxWidth: 560, ml: 'auto' }} data-testid="advance-box">
              <Typography variant="subtitle2" sx={{ fontWeight: 800, color: '#1a237e', mb: 1 }}>Advance received now (optional)</Typography>
              <Stack spacing={1.5}>
                <TextField
                  size="small" type="number" label="Advance amount" value={advance} onChange={(e) => { setAdvance(e.target.value); setAdvanceError(null); }}
                  error={Boolean(advanceError)} helperText={advanceError ?? (advanceNumber > 0 && orderTotal > 0 ? `Balance after the advance: ₹${Math.max(orderTotal - advanceNumber, 0).toFixed(2)}` : 'Leave empty if nothing was paid yet')}
                  slotProps={{ input: { startAdornment: <InputAdornment position="start">₹</InputAdornment> }, htmlInput: { min: 0, step: 'any', 'data-testid': 'advance-amount' } }}
                />
                {advanceNumber > 0 && <PaymentDetailsFields value={advDetails} onChange={setAdvDetails} idPrefix="adv" />}
                <TextField
                  size="small" type="date" label="Balance will be paid by (optional)" value={payBy} onChange={(e) => setPayBy(e.target.value)}
                  slotProps={{ inputLabel: { shrink: true }, htmlInput: { 'data-testid': 'order-pay-by' } }}
                  helperText="If the customer will pay the rest later: the Dashboard reminds you on that day and the bill shows it."
                />
              </Stack>
            </Paper>
          )}

          <Stack direction="row" spacing={2}>
            <Button
              type="submit"
              variant="contained"
              sx={{ bgcolor: '#1a237e' }}
              disabled={createMutation.isPending}
            >
              {isQuick ? 'Generate Invoice & Job Card' : 'Create Quotation'}
            </Button>
            <Button onClick={() => navigate(isQuick ? '/dashboard' : '/quotations')} disabled={createMutation.isPending}>
              Cancel
            </Button>
          </Stack>
        </form>
      </FormProvider>
      <CustomerHistoryPanel customerId={isQuick ? (initialCustomerId ? Number(initialCustomerId) : null) : selectedCustomer?.id} />
      </Box>
      {/* the price, always in view on the right: each part separately, updated as the options are chosen */}
      <Box sx={{ position: { lg: 'sticky' }, top: { lg: 76 }, order: { xs: -1, lg: 0 } }}>
        <PricePanel
          preview={preview}
          items={watchedItems ?? []}
          withGst={Boolean(withGst)}
          discountLabel={activeDiscount.discount_type === 'percent' ? `Discount (${activeDiscount.discount_value}%)` : 'Discount'}
          advance={isQuick ? advanceNumber : 0}
        />
      </Box>
      </Box>
    </Box>
  );
}