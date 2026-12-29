import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  Alert, Autocomplete, Box, Button, Checkbox, Chip, CircularProgress, Collapse, Dialog, DialogActions, DialogContent, DialogTitle,
  FormControlLabel, Grid, IconButton, InputAdornment, Paper, TextField, ToggleButton, ToggleButtonGroup, Tooltip, Typography,
} from '@mui/material';
import PersonAddIcon from '@mui/icons-material/PersonAdd';
import CloseIcon from '@mui/icons-material/Close';
import ConfirmDialog from '../ConfirmDialog';
import PriorityHighIcon from '@mui/icons-material/PriorityHigh';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import { customersApi } from '../../api/customersApi';
import { taxesApi } from '../../api/taxesApi';
import { useServiceOptions, type ServiceOption } from '../../hooks/useServiceOptions';
import { getErrorMessage } from '../../utils/api';
import type { Customer } from '../../types/customers';

// ---- helpers -------------------------------------------------------------------

// Local (not UTC) date, so the form shows the right day in India early morning too.
function todayDateString(): string {
  const d = new Date();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${mm}-${dd}`;
}

const SHOP_OPEN_HOUR = 9;
const SHOP_CLOSE_HOUR = 20;

/**
 * Suggested time for the first proof: an hour from now, rounded up to the next
 * quarter hour, kept inside shop hours (before opening -> opening time;
 * after closing -> 10:00 the next morning). Staff can still change it.
 */
export function defaultProofSlot(now: Date = new Date()): { date: string; time: string } {
  const d = new Date(now.getTime() + 60 * 60 * 1000);
  d.setMinutes(Math.ceil(d.getMinutes() / 15) * 15, 0, 0);
  if (d.getHours() >= SHOP_CLOSE_HOUR) {
    d.setDate(d.getDate() + 1);
    d.setHours(10, 0, 0, 0);
  } else if (d.getHours() < SHOP_OPEN_HOUR) {
    d.setHours(SHOP_OPEN_HOUR, 0, 0, 0);
  }
  const pad = (n: number) => String(n).padStart(2, '0');
  return { date: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`, time: `${pad(d.getHours())}:${pad(d.getMinutes())}` };
}

function nowTimeString(): string {
  return new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: true });
}

/** Digits only, without a leading +91 / 91 / 0 -> the 10-digit number (or whatever was typed). */
export function normalizePhone(raw: string): string {
  let d = raw.replace(/\D/g, '');
  if (d.length === 12 && d.startsWith('91')) d = d.slice(2);
  else if (d.length === 11 && d.startsWith('0')) d = d.slice(1);
  return d;
}

const isValidPhone = (digits: string) => /^\d{10}$/.test(digits);
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const GSTIN_RE = /^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;

type FieldKey =
  | 'billing' | 'phone' | 'whatsapp' | 'email' | 'gstin'
  | 'proof1Date' | 'proof1Time' | 'deliveryDate' | 'service';

// Top-to-bottom order, used to jump to the first problem.
const FIELD_ORDER: FieldKey[] = [
  'billing', 'phone', 'whatsapp', 'email', 'gstin', 'proof1Date', 'proof1Time', 'deliveryDate', 'service',
];
const FIELD_LABEL: Record<FieldKey, string> = {
  billing: 'Billing Person Name', phone: 'Phone Number', whatsapp: 'WhatsApp Number', email: 'Email',
  gstin: 'Customer GSTIN', proof1Date: 'Proof 1 Date', proof1Time: 'Proof 1 Time',
  deliveryDate: 'Delivery Date', service: 'Service',
};
const FIELD_ID: Record<FieldKey, string> = {
  billing: 'qo-billing', phone: 'qo-phone', whatsapp: 'qo-whatsapp', email: 'qo-email', gstin: 'qo-gstin',
  proof1Date: 'qo-proof1-date', proof1Time: 'qo-proof1-time', deliveryDate: 'qo-delivery-date', service: 'qo-service',
};

function Section({ n, title, children }: { n: number; title: string; children: ReactNode }) {
  return (
    <Box sx={{ mb: 1.75 }}>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 1 }}>
        <Box
          sx={{
            width: 22, height: 22, borderRadius: '50%', bgcolor: '#1a237e', color: '#fff',
            fontSize: 12, fontWeight: 700, display: 'flex', alignItems: 'center', justifyContent: 'center',
          }}
        >
          {n}
        </Box>
        <Typography sx={{ fontWeight: 800, color: '#1a237e', fontSize: '0.95rem' }}>{title}</Typography>
      </Box>
      {children}
    </Box>
  );
}

// Browser autofill is unhelpful on a counter screen shared by many customers.
const noAutofill = { autoComplete: 'off' } as const;
const dateProps = { slotProps: { inputLabel: { shrink: true } } } as const;

interface WebOrderPrefill {
  id: string;
  orderNumber: string;
  name: string;
  phone: string;
  email: string;
  address: string;
  total: number;
  items: string[];
}

// ---- component -----------------------------------------------------------------

// The first line of the Billing Person Name list: opens the 'add a new person' window.
const ADD_PERSON = { id: -1, name: '', created_at: '', __add: true } as Customer & { __add: true };
const isAdd = (o: unknown): o is typeof ADD_PERSON => typeof o === 'object' && o !== null && '__add' in o;

export default function QuickOrderForm() {
  const navigate = useNavigate();
  const location = useLocation();
  // set by "Take order" on the Website Orders page
  const webOrder = (location.state as { webOrder?: WebOrderPrefill } | null)?.webOrder ?? null;
  const queryClient = useQueryClient();

  const defaultsQuery = useQuery({ queryKey: ['billing-defaults'], queryFn: customersApi.billingDefaults });
  const taxesQuery = useQuery({ queryKey: ['taxes'], queryFn: taxesApi.list });
  const { services, isLoading: servicesLoading } = useServiceOptions();
  const gstRate = (taxesQuery.data ?? []).find((t) => t.is_default && t.is_active)?.rate_percent ?? 18;

  const [orderTime, setOrderTime] = useState(nowTimeString());
  const [linked, setLinked] = useState<Customer | null>(null);
  const [billingName, setBillingName] = useState('');
  const [billingEdited, setBillingEdited] = useState(false);
  // Customer Name follows the Billing Person Name until it is typed (or a saved customer has a different one).
  const [customerTyped, setCustomerTyped] = useState<string | null>(null);
  const customerName = customerTyped ?? billingName;
  const [phone, setPhone] = useState('');
  // WhatsApp follows the phone number while "same as phone" is ticked, which it is unless a different number is entered.
  const [whatsappTyped, setWhatsappTyped] = useState('');
  const [sameWhatsapp, setSameWhatsapp] = useState(true);
  const whatsapp = sameWhatsapp ? phone : whatsappTyped;
  const [email, setEmail] = useState('');
  const [gstin, setGstin] = useState('');
  const [address, setAddress] = useState('');
  const [withGst, setWithGst] = useState(false);
  const [proofSlot] = useState(() => defaultProofSlot());
  const [proof1Date, setProof1Date] = useState(proofSlot.date);
  const [proof1Time, setProof1Time] = useState(proofSlot.time);
  const [proof2Date, setProof2Date] = useState('');
  const [proof2Time, setProof2Time] = useState('');
  // Proof 3, 4 ... as many as the customer needs
  const [moreProofs, setMoreProofs] = useState<{ date: string; time: string }[]>([]);
  const [deliveryDate, setDeliveryDate] = useState(proofSlot.date);
  const [deliveryTouched, setDeliveryTouched] = useState(false);
  const [deliveryTime, setDeliveryTime] = useState('');
  const [service, setService] = useState<ServiceOption | null>(null);
  const [serviceFilter, setServiceFilter] = useState('');
  const [urgent, setUrgent] = useState(false);
  const [moreDetails, setMoreDetails] = useState(false);

  const [touched, setTouched] = useState<Partial<Record<FieldKey, boolean>>>({});
  const [submitted, setSubmitted] = useState(false);
  const [lookupNotice, setLookupNotice] = useState('');

  // The delivery is on the day of the LAST proof or later, never before it: it follows the last proof until it is typed by hand,
  // and it is moved up whenever a proof is set after it.
  const lastProofDate = [proof1Date, proof2Date, ...moreProofs.map((p) => p.date)].filter(Boolean).sort().pop() ?? '';
  useEffect(() => {
    if (lastProofDate && (!deliveryTouched || (deliveryDate && deliveryDate < lastProofDate))) setDeliveryDate(lastProofDate);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lastProofDate]);

  // Keep the "Time" chip ticking so it always shows the current order time.
  useEffect(() => {
    const timer = setInterval(() => setOrderTime(nowTimeString()), 30_000);
    return () => clearInterval(timer);
  }, []);

  // Pre-fill the next walk-in placeholder ("Person 15") until staff type their own name.
  const nextPerson = defaultsQuery.data?.next_person_name ?? '';
  useEffect(() => {
    if (nextPerson && !billingEdited && !linked) setBillingName(nextPerson);
  }, [nextPerson, billingEdited, linked]);

  // ---- customer lookup for the billing-name dropdown ----
  // The Billing Person Name drop-down lists every saved name (A to Z); typing narrows it down.
  const personsQuery = useQuery({ queryKey: ['billing-persons'], queryFn: customersApi.billingPersons });
  const needle = billingName.trim().toLowerCase();
  const shownPersons = (personsQuery.data ?? []).filter((c) => {
    if (!needle || !billingEdited || linked) return true;
    return [c.billing_person_name, c.name, c.phone].some((v) => (v ?? '').toLowerCase().includes(needle));
  });
  const nameOptions: (Customer | typeof ADD_PERSON)[] = [ADD_PERSON, ...shownPersons];

  // ---- add a new person / remove a name that is not needed ----
  const [addOpen, setAddOpen] = useState(false);
  const [newName, setNewName] = useState('');
  const [newPhone, setNewPhone] = useState('');
  const [addTouched, setAddTouched] = useState(false);
  const [removing, setRemoving] = useState<Customer | null>(null);
  const [listOpen, setListOpen] = useState(false); // the name list; kept closed while the add / remove windows are open
  const newNameError = !newName.trim() ? 'Enter the name' : '';
  const newPhoneError = newPhone.trim() && !isValidPhone(normalizePhone(newPhone)) ? 'Enter a 10-digit mobile number' : '';
  const addPersonMutation = useMutation({
    mutationFn: () =>
      customersApi.create({
        name: newName.trim(), billing_person_name: newName.trim(), phone: normalizePhone(newPhone) || null,
      }),
    onSuccess: (created) => {
      queryClient.invalidateQueries({ queryKey: ['billing-persons'] });
      queryClient.invalidateQueries({ queryKey: ['customers'] });
      setAddOpen(false);
      setNewName('');
      setNewPhone('');
      setAddTouched(false);
      applyCustomer(created);
    },
  });
  const removePersonMutation = useMutation({
    mutationFn: (id: number) => customersApi.update(id, { hidden_in_billing: true }),
    onSuccess: (_, id) => {
      queryClient.invalidateQueries({ queryKey: ['billing-persons'] });
      queryClient.invalidateQueries({ queryKey: ['billing-defaults'] });
      if (linked?.id === id) clearLinked();
      setRemoving(null);
    },
  });

  // A saved customer keeps their own name; one who is billed under that same name follows the Billing Person Name.
  const ownName = (c: Customer) => (c.billing_person_name && c.name === c.billing_person_name ? null : c.name);

  function applyCustomer(c: Customer, onlyEmpty = false) {
    const fill = (current: string, incoming: string | null | undefined) =>
      onlyEmpty && current ? current : (incoming ?? '');
    setLinked(c);
    setBillingEdited(true);
    setBillingName(onlyEmpty && billingEdited && billingName ? billingName : c.billing_person_name || c.name);
    if (!onlyEmpty || !customerTyped) setCustomerTyped(ownName(c));
    setPhone(fill(phone, c.phone));
    if (!onlyEmpty || sameWhatsapp) {
      // keep the number staff are looking at when the record has none of its own
      const saved = normalizePhone(c.whatsapp_number ?? '');
      const same = !saved || saved === normalizePhone(fill(phone, c.phone));
      setWhatsappTyped(same ? '' : saved);
      setSameWhatsapp(same);
    }
    setEmail(fill(email, c.email));
    setGstin(fill(gstin, c.gstin));
    setAddress(fill(address, c.address));
  }

  function clearLinked() {
    setLinked(null);
    setLookupNotice('');
    setBillingEdited(false);
    setCustomerTyped(null);
    setPhone('');
    setWhatsappTyped('');
    setSameWhatsapp(true);
    setEmail('');
    setGstin('');
    setAddress('');
  }

  // Typing a phone number that already belongs to a customer loads their saved details.
  async function lookupByPhone(number: string = phone) {
    setTouched((t) => ({ ...t, phone: true }));
    const digits = normalizePhone(number);
    if (linked || !isValidPhone(digits)) return;
    try {
      const matches = await customersApi.search(digits);
      const exact = matches.find((m) => normalizePhone(m.phone ?? '') === digits);
      if (exact) {
        applyCustomer(exact, true);
        setLookupNotice('This phone number belongs to an existing customer — saved details were loaded.');
      }
    } catch {
      /* lookup is a convenience; ignore failures */
    }
  }

  // Only the WhatsApp number was typed: it is the customer's phone number too.
  function whatsappDone() {
    touch('whatsapp')();
    if (!sameWhatsapp && !phone.trim() && isValidPhone(normalizePhone(whatsappTyped))) {
      const number = whatsappTyped;
      setPhone(number);
      setSameWhatsapp(true);
      void lookupByPhone(number);
    }
  }

  // Fill the customer from the website order. A phone number we already know keeps the shop's saved details.
  useEffect(() => {
    if (!webOrder) return;
    const digits = normalizePhone(webOrder.phone);
    setLinked(null);
    setBillingEdited(true);
    setBillingName(webOrder.name);
    setCustomerTyped(null);
    setPhone(digits);
    setSameWhatsapp(true);
    setEmail(webOrder.email);
    setAddress(webOrder.address);
    setMoreDetails(true);
    if (!isValidPhone(digits)) return;
    customersApi.search(digits).then((matches) => {
      const exact = matches.find((m) => normalizePhone(m.phone ?? '') === digits);
      if (!exact) return;
      applyCustomer(exact);
      if (!exact.address) setAddress(webOrder.address);
      if (!exact.email) setEmail(webOrder.email);
      setLookupNotice('This phone number belongs to an existing customer — saved details were loaded.');
    }).catch(() => { /* the website details stay in the form */ });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [webOrder?.id]);

  // ---- validation ----
  const errors = useMemo(() => {
    const e: Partial<Record<FieldKey, string>> = {};
    if (!billingName.trim()) e.billing = 'Enter the billing person name';
    if (phone.trim() && !isValidPhone(normalizePhone(phone))) e.phone = 'Enter a 10-digit mobile number';
    if (whatsapp.trim() && !isValidPhone(normalizePhone(whatsapp))) e.whatsapp = 'Enter a 10-digit number';
    if (email.trim() && !EMAIL_RE.test(email.trim())) e.email = 'Enter a valid email, e.g. name@example.com';
    if (withGst && gstin.trim() && !GSTIN_RE.test(gstin.trim().toUpperCase())) {
      e.gstin = '15 characters, e.g. 33AAAAA0000A1Z5';
    }
    if (!proof1Date) e.proof1Date = 'Required';
    if (!proof1Time) e.proof1Time = 'Required — when the first design proof is due';
    if (!deliveryDate) e.deliveryDate = 'Required';
    else if (lastProofDate && deliveryDate < lastProofDate) e.deliveryDate = `Cannot be before the last proof (${lastProofDate.split('-').reverse().join('-')})`;
    if (!service) e.service = 'Choose a service';
    return e;
  }, [billingName, phone, whatsapp, email, gstin, withGst, proof1Date, proof1Time, deliveryDate, lastProofDate, service]);

  const touch = (k: FieldKey) => () => setTouched((t) => ({ ...t, [k]: true }));
  const showError = (k: FieldKey) => Boolean(errors[k]) && (submitted || Boolean(touched[k]));
  const helper = (k: FieldKey, fallback?: ReactNode): ReactNode => (showError(k) ? errors[k] : fallback);
  const errorKeys = FIELD_ORDER.filter((k) => errors[k]);

  // ---- submit ----
  const createOrderMutation = useMutation({
    mutationFn: async () => {
      const billing = billingName.trim();
      const digits = normalizePhone(phone);
      const wa = normalizePhone(whatsapp);
      const gst = withGst ? gstin.trim().toUpperCase() : '';

      let target = linked;
      if (!target && isValidPhone(digits)) {
        const matches = await customersApi.search(digits);
        target = matches.find((m) => normalizePhone(m.phone ?? '') === digits) ?? null;
      }

      if (target) {
        // a record found by the phone number only (never loaded on screen) keeps its own name
        const newName = customerTyped ?? (linked ? billing : '');
        return customersApi.update(target.id, {
          ...(newName.trim() ? { name: newName.trim() } : {}),
          hidden_in_billing: false,
          billing_person_name: billing,
          ...(digits ? { phone: digits } : {}),
          ...(wa ? { whatsapp_number: wa } : {}),
          ...(email.trim() ? { email: email.trim() } : {}),
          ...(gst ? { gstin: gst } : {}),
          ...(address.trim() ? { address: address.trim() } : {}),
        });
      }
      return customersApi.create({
        name: customerName.trim() || billing,
        billing_person_name: billing,
        phone: digits || null,
        whatsapp_number: wa || null,
        email: email.trim() || null,
        gstin: gst || null,
        address: address.trim() || null,
      });
    },
    onSuccess: (customer) => {
      const params = new URLSearchParams({
        quick: '1',
        customerId: String(customer.id),
        customerName: customer.name,
        categoryId: String(service!.categoryId),
        ...(service!.documentOptionId ? { documentId: String(service!.documentOptionId) } : {}),
        withGst: withGst ? '1' : '0',
        proof1Date,
        proof1Time,
        proof2Date,
        proof2Time,
        ...(moreProofs.some((p) => p.date) ? { moreProofs: JSON.stringify(moreProofs.filter((p) => p.date)) } : {}),
        deliveryDate,
        deliveryTime,
        ...(urgent ? { priority: 'urgent' } : {}),
        ...(webOrder ? { webOrder: webOrder.id, webOrderNo: webOrder.orderNumber } : {}),
      });
      navigate(`/quotations/new?${params.toString()}`);
    },
  });

  function handleStart() {
    setSubmitted(true);
    const first = FIELD_ORDER.find((k) => errors[k]);
    if (first) {
      const el = document.getElementById(FIELD_ID[first]);
      el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      window.setTimeout(() => el?.focus({ preventScroll: true }), 300);
      return;
    }
    createOrderMutation.mutate();
  }

  const wanted = serviceFilter.trim().toLowerCase();
  const shownServices = services.filter((c) => `${c.name} ${c.family}`.toLowerCase().includes(wanted));
  const small = { size: 'small' as const, fullWidth: true };

  return (
    <Paper
      elevation={0}
      sx={{ p: { xs: 1.75, md: 2.25 }, borderRadius: 3, border: '1px solid #dfe4f1', bgcolor: '#fff', boxShadow: '0 4px 24px rgba(26,35,126,0.06)' }}
    >
      <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 1, mb: 1.25, flexWrap: 'wrap' }}>
        <Typography variant="h6" sx={{ fontWeight: 800, color: '#1a237e', lineHeight: 1.15 }}>
          Start New Order
        </Typography>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
          <Chip
            data-testid="urgent-toggle"
            clickable
            color={urgent ? 'error' : 'default'}
            variant={urgent ? 'filled' : 'outlined'}
            icon={<PriorityHighIcon />}
            label={urgent ? 'URGENT job' : 'Mark urgent'}
            onClick={() => setUrgent((u) => !u)}
            sx={{ fontWeight: urgent ? 900 : 600 }}
          />
          <Chip size="small" label={`${todayDateString()}  ·  ${orderTime}`} variant="outlined" sx={{ fontWeight: 600 }} />
        </Box>
      </Box>

      {webOrder && (
        <Alert severity="info" sx={{ mb: 1.5 }} onClose={() => navigate('/dashboard', { replace: true, state: null })} data-testid="web-order-banner">
          <b>Website order {webOrder.orderNumber}</b> (₹{webOrder.total.toLocaleString('en-IN')}): {webOrder.items.join('; ')}.
          {' '}Choose the service and the dates, then press Start.
        </Alert>
      )}

      {createOrderMutation.isError && (
        <Alert severity="error" sx={{ mb: 1.5 }}>
          {getErrorMessage(createOrderMutation.error, 'Could not start the order. Please try again.')}
        </Alert>
      )}

      {/* 1 ── Service (first, and with room to choose) ───────────────────── */}
      <Section n={1} title="Service">
        <TextField
          id={FIELD_ID.service}
          {...small}
          placeholder="Search a service..."
          value={serviceFilter}
          onChange={(e) => setServiceFilter(e.target.value)}
          sx={{ mb: 1 }}
          error={showError('service')}
          helperText={helper('service')}
          slotProps={{ htmlInput: { ...noAutofill, name: 'qo-service-filter', 'aria-label': 'Service' } }}
        />
        <Box
          data-testid="service-tiles"
          sx={{
            display: 'grid', gridTemplateColumns: { xs: 'repeat(2, 1fr)', sm: 'repeat(3, 1fr)' }, gap: 0.75,
            maxHeight: 214, overflowY: 'auto', pr: 0.5,
          }}
        >
          {servicesLoading && <CircularProgress size={20} />}
          {shownServices.map((c) => {
            const on = service?.id === c.id;
            return (
              <Button
                key={c.id}
                data-testid="service-tile"
                aria-pressed={on}
                onClick={() => { setService(c); setTouched((t) => ({ ...t, service: true })); }}
                variant={on ? 'contained' : 'outlined'}
                sx={{
                  textTransform: 'none', fontWeight: 700, fontSize: 13, lineHeight: 1.2, py: 0.75, px: 1, minHeight: 40,
                  justifyContent: 'center', textAlign: 'center',
                  ...(on ? { bgcolor: '#1a237e', '&:hover': { bgcolor: '#0d145e' } } : { borderColor: '#c5cae9', color: '#1a237e' }),
                }}
              >
                {c.name}
              </Button>
            );
          })}
          {!servicesLoading && shownServices.length === 0 && (
            <Typography variant="body2" color="text.secondary" sx={{ gridColumn: '1 / -1' }}>No service matches.</Typography>
          )}
        </Box>
        {service && (
          <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 0.5 }}>
            Selected: <strong>{service.name}</strong> - next you choose the exact item and options.
          </Typography>
        )}
      </Section>

      {/* 2 ── Customer ─────────────────────────────────────────────── */}
      <Section n={2} title="Customer">
        {linked && (
          <Alert
            severity="success"
            sx={{ mb: 1, py: 0 }}
            action={<Button color="inherit" size="small" onClick={clearLinked}>New customer</Button>}
          >
            {lookupNotice || 'Existing customer selected.'} Editing a field updates their record.
          </Alert>
        )}
        <Grid container spacing={1.25}>
          <Grid size={{ xs: 12, sm: 6 }}>
            <Autocomplete
              id={FIELD_ID.billing}
              size="small"
              freeSolo
              forcePopupIcon
              openOnFocus
              open={listOpen && !addOpen && !removing}
              onOpen={() => setListOpen(true)}
              onClose={() => setListOpen(false)}
              options={nameOptions}
              filterOptions={(o) => o}
              inputValue={billingName}
              onInputChange={(_, value, reason) => {
                if (reason === 'input' || reason === 'clear') {
                  setBillingName(value);
                  setBillingEdited(true);
                }
              }}
              onChange={(_, value) => {
                if (isAdd(value)) {
                  setListOpen(false);
                  setNewName(billingName.trim() && billingEdited && !/^Person \d+$/i.test(billingName.trim()) ? billingName.trim() : '');
                  setAddOpen(true);
                } else if (value && typeof value !== 'string') applyCustomer(value);
              }}
              getOptionLabel={(o) => (typeof o === 'string' ? o : isAdd(o) ? billingName : o.billing_person_name || o.name)}
              getOptionKey={(o) => (typeof o === 'string' ? o : o.id)}
              renderOption={(props, o) => {
                const { key, ...rest } = props as typeof props & { key: string };
                if (isAdd(o)) {
                  return (
                    <li key={key} {...rest} data-testid="billing-add-new">
                      <PersonAddIcon fontSize="small" color="primary" sx={{ mr: 1 }} />
                      <Typography sx={{ fontWeight: 700, color: 'primary.main' }}>Add a new person…</Typography>
                    </li>
                  );
                }
                return (
                  <li key={key} {...rest} data-testid="billing-person-option" data-person={o.id} style={{ ...(rest as { style?: React.CSSProperties }).style, display: 'flex', alignItems: 'center' }}>
                    <Box sx={{ flexGrow: 1, minWidth: 0 }}>
                      <Typography sx={{ fontWeight: 600 }}>{o.billing_person_name || o.name}</Typography>
                      <Typography variant="caption" color="text.secondary">
                        {[o.name !== o.billing_person_name ? o.name : '', o.phone].filter(Boolean).join(' · ') || 'No phone saved'}
                      </Typography>
                    </Box>
                    <Tooltip title="Remove this name from the list (its orders and bills stay)">
                      <IconButton
                        size="small" aria-label={`Remove ${o.billing_person_name || o.name} from the list`} data-testid={`remove-person-${o.id}`}
                        onClick={(e) => { e.stopPropagation(); e.preventDefault(); setListOpen(false); setRemoving(o); }}
                      >
                        <CloseIcon fontSize="small" />
                      </IconButton>
                    </Tooltip>
                  </li>
                );
              }}
              renderInput={(params) => (
                <TextField
                  {...params}
                  label="Billing Person Name"
                  required
                  onBlur={touch('billing')}
                  error={showError('billing')}
                  helperText={helper('billing', 'Select a saved name, or choose "Add a new person"')}
                  slotProps={{ ...params.slotProps, htmlInput: { ...params.slotProps.htmlInput, ...noAutofill, name: 'qo-billing-person' } }}
                />
              )}
            />
          </Grid>
          <Grid size={{ xs: 12, sm: 6 }}>
            <TextField
              {...small}
              label="Customer Name"
              value={customerName}
              onChange={(e) => setCustomerTyped(e.target.value)}
              onBlur={() => { if (customerTyped !== null && !customerTyped.trim()) setCustomerTyped(null); }}
              helperText="Name printed on the bill. Filled from the billing person - change it if different."
              slotProps={{ htmlInput: { ...noAutofill, name: 'qo-customer-name', 'data-testid': 'customer-name', maxLength: 120 } }}
            />
          </Grid>
          <Grid size={{ xs: 12, sm: 6 }}>
            <TextField
              id={FIELD_ID.phone}
              {...small}
              label="Phone Number"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              onBlur={() => lookupByPhone()}
              error={showError('phone')}
              helperText={helper('phone')}
              slotProps={{
                input: { startAdornment: <InputAdornment position="start">+91</InputAdornment> },
                htmlInput: { ...noAutofill, name: 'qo-phone', inputMode: 'numeric', maxLength: 16 },
              }}
            />
          </Grid>
          <Grid size={{ xs: 12, sm: 6 }}>
            <TextField
              id={FIELD_ID.whatsapp}
              {...small}
              label="WhatsApp Number"
              value={whatsapp}
              onChange={(e) => { setWhatsappTyped(e.target.value); setSameWhatsapp(false); }}
              onBlur={whatsappDone}
              error={showError('whatsapp')}
              helperText={helper('whatsapp')}
              slotProps={{
                input: { startAdornment: <InputAdornment position="start">+91</InputAdornment> },
                htmlInput: { ...noAutofill, name: 'qo-whatsapp', inputMode: 'numeric', maxLength: 16 },
              }}
            />
          </Grid>
          <Grid size={{ xs: 12, sm: 6 }} sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <FormControlLabel
              sx={{ m: 0 }}
              control={<Checkbox size="small" checked={sameWhatsapp} data-testid="same-whatsapp" onChange={(e) => { if (!e.target.checked) setWhatsappTyped(phone); setSameWhatsapp(e.target.checked); }} />}
              label={<Typography variant="caption">WhatsApp same as phone</Typography>}
            />
            <Button size="small" onClick={() => setMoreDetails((v) => !v)} endIcon={<ExpandMoreIcon sx={{ transform: moreDetails ? 'rotate(180deg)' : 'none' }} />}>
              More details
            </Button>
          </Grid>
        </Grid>
        <Collapse in={moreDetails || Boolean(errors.email)} unmountOnExit={false}>
          <Grid container spacing={1.25} sx={{ mt: 0 }}>
            <Grid size={{ xs: 12, sm: 6 }}>
              <TextField
                id={FIELD_ID.email}
                {...small}
                label="Email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                onBlur={touch('email')}
                error={showError('email')}
                helperText={helper('email')}
                slotProps={{ htmlInput: { ...noAutofill, name: 'qo-email' } }}
              />
            </Grid>
            <Grid size={{ xs: 12 }}>
              <TextField {...small} label="Address" multiline minRows={1} maxRows={3} value={address} onChange={(e) => setAddress(e.target.value)} slotProps={{ htmlInput: { ...noAutofill, name: 'qo-address' } }} />
            </Grid>
          </Grid>
        </Collapse>
      </Section>

      {/* 3 ── Bill type ─────────────────────────────────────────────── */}
      <Section n={3} title="Bill type">
        <ToggleButtonGroup
          exclusive
          fullWidth
          size="small"
          color="primary"
          value={withGst ? 'gst' : 'cash'}
          onChange={(_, value: 'gst' | 'cash' | null) => value && setWithGst(value === 'gst')}
        >
          <ToggleButton value="gst" sx={{ fontWeight: 700 }}>With GST</ToggleButton>
          <ToggleButton value="cash" sx={{ fontWeight: 700 }}>Without GST</ToggleButton>
        </ToggleButtonGroup>
        <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 0.5 }}>
          {withGst
            ? `Tax Invoice (A4): ${gstRate}% GST added as CGST ${gstRate / 2}% + SGST ${gstRate / 2}%.`
            : 'Cash Bill (A5): no tax - the total is just the item prices.'}
        </Typography>
        {withGst && (
          <TextField
            id={FIELD_ID.gstin}
            {...small}
            label="Customer GSTIN (optional)"
            sx={{ mt: 1 }}
            value={gstin}
            onChange={(e) => setGstin(e.target.value.toUpperCase())}
            onBlur={touch('gstin')}
            error={showError('gstin')}
            helperText={helper('gstin')}
            slotProps={{ htmlInput: { ...noAutofill, name: 'qo-gstin', maxLength: 15 } }}
          />
        )}
      </Section>

      {/* 4 ── Schedule ──────────────────────────────────────────────── */}
      <Section n={4} title="Proof & delivery">
        <Grid container spacing={1.25}>
          <Grid size={{ xs: 6, sm: 4 }}>
            <TextField id={FIELD_ID.proof1Date} {...small} label="Proof 1 Date" type="date" required value={proof1Date} onChange={(e) => setProof1Date(e.target.value)} onBlur={touch('proof1Date')} error={showError('proof1Date')} helperText={helper('proof1Date')} {...dateProps} />
          </Grid>
          <Grid size={{ xs: 6, sm: 2 }}>
            <TextField id={FIELD_ID.proof1Time} {...small} label="Proof 1 Time" type="time" required value={proof1Time} onChange={(e) => setProof1Time(e.target.value)} onBlur={touch('proof1Time')} error={showError('proof1Time')} helperText={helper('proof1Time')} {...dateProps} />
          </Grid>
          <Grid size={{ xs: 6, sm: 4 }}>
            <TextField {...small} label="Proof 2 Date" type="date" value={proof2Date} onChange={(e) => setProof2Date(e.target.value)} {...dateProps} />
          </Grid>
          <Grid size={{ xs: 6, sm: 2 }}>
            <TextField {...small} label="Proof 2 Time" type="time" value={proof2Time} onChange={(e) => setProof2Time(e.target.value)} {...dateProps} />
          </Grid>
          <Grid size={{ xs: 6, sm: 4 }}>
            <TextField id={FIELD_ID.deliveryDate} {...small} label="Delivery Date" type="date" required value={deliveryDate} onChange={(e) => { setDeliveryDate(e.target.value); setDeliveryTouched(true); }} onBlur={touch('deliveryDate')} error={showError('deliveryDate')} helperText={helper('deliveryDate', lastProofDate ? 'On or after the last proof' : undefined)} {...dateProps} slotProps={{ inputLabel: { shrink: true }, htmlInput: { min: lastProofDate || undefined, 'data-testid': 'delivery-date' } }} />
          </Grid>
          <Grid size={{ xs: 6, sm: 2 }}>
            <TextField {...small} label="Delivery Time" type="time" value={deliveryTime} onChange={(e) => setDeliveryTime(e.target.value)} {...dateProps} />
          </Grid>
          {moreProofs.map((p, i) => (
            <Grid size={{ xs: 12 }} key={i} data-testid={`extra-proof-${i}`}>
              <Grid container spacing={1.25} sx={{ alignItems: 'center' }}>
                <Grid size={{ xs: 6, sm: 4 }}>
                  <TextField {...small} label={`Proof ${i + 3} Date`} type="date" value={p.date} onChange={(e) => setMoreProofs((l) => l.map((x, k) => (k === i ? { ...x, date: e.target.value } : x)))} {...dateProps}
                    slotProps={{ inputLabel: { shrink: true }, htmlInput: { 'data-testid': `extra-proof-date-${i}` } }} />
                </Grid>
                <Grid size={{ xs: 5, sm: 2 }}>
                  <TextField {...small} label={`Proof ${i + 3} Time`} type="time" value={p.time} onChange={(e) => setMoreProofs((l) => l.map((x, k) => (k === i ? { ...x, time: e.target.value } : x)))} {...dateProps}
                    slotProps={{ inputLabel: { shrink: true }, htmlInput: { 'data-testid': `extra-proof-time-${i}` } }} />
                </Grid>
                <Grid size={{ xs: 1 }}>
                  <Tooltip title="Remove this proof">
                    <IconButton size="small" aria-label="Remove proof" data-testid={`extra-proof-remove-${i}`} onClick={() => setMoreProofs((l) => l.filter((_, k) => k !== i))}><CloseIcon fontSize="small" /></IconButton>
                  </Tooltip>
                </Grid>
              </Grid>
            </Grid>
          ))}
          <Grid size={{ xs: 12 }} sx={{ display: 'flex', alignItems: 'center', gap: 1.5, flexWrap: 'wrap' }}>
            <Button size="small" disabled={!proof2Date} data-testid="add-proof" onClick={() => setMoreProofs((l) => [...l, { date: lastProofDate || deliveryDate || todayDateString(), time: '' }])}>
              + Add another proof
            </Button>
            <Typography variant="caption" color="text.secondary">As many proofs as the customer needs (fill Proof 2 first). The delivery date is on or after the last proof.</Typography>
          </Grid>
        </Grid>
      </Section>

      {submitted && errorKeys.length > 0 && (
        <Alert severity="error" sx={{ mb: 1.5, py: 0 }}>
          Please complete: <strong>{errorKeys.map((k) => FIELD_LABEL[k]).join(', ')}</strong>
        </Alert>
      )}

      <Button
        variant="contained"
        fullWidth
        sx={{ bgcolor: urgent ? '#c62828' : '#1a237e', py: 1.1, fontSize: '1rem', fontWeight: 700, borderRadius: 2, '&:hover': { bgcolor: urgent ? '#8e0000' : '#0d145e' } }}
        disabled={createOrderMutation.isPending}
        onClick={handleStart}
        startIcon={createOrderMutation.isPending ? <CircularProgress size={18} color="inherit" /> : undefined}
      >
        {createOrderMutation.isPending ? 'Starting…' : 'Start Order'}
      </Button>

      <Dialog open={addOpen} onClose={() => !addPersonMutation.isPending && setAddOpen(false)} maxWidth="xs" fullWidth disableRestoreFocus data-testid="add-person-dialog">
        <DialogTitle>Add a new person</DialogTitle>
        <DialogContent>
          {addPersonMutation.isError && <Alert severity="error" sx={{ mb: 2 }}>{getErrorMessage(addPersonMutation.error, 'Could not add the person')}</Alert>}
          <Box sx={{ display: 'grid', gap: 2, mt: 1 }}>
            <TextField
              autoFocus required label="Billing person name" value={newName} onChange={(e) => setNewName(e.target.value)}
              error={addTouched && Boolean(newNameError)} helperText={addTouched && newNameError ? newNameError : undefined}
              slotProps={{ htmlInput: { 'data-testid': 'new-person-name', maxLength: 120, autoComplete: 'off' } }}
            />
            <TextField
              label="Phone number (optional)" value={newPhone} onChange={(e) => setNewPhone(e.target.value)}
              error={addTouched && Boolean(newPhoneError)} helperText={addTouched && newPhoneError ? newPhoneError : 'Saved with the name, so the next order fills it in.'}
              slotProps={{ input: { startAdornment: <InputAdornment position="start">+91</InputAdornment> }, htmlInput: { 'data-testid': 'new-person-phone', inputMode: 'numeric', maxLength: 16, autoComplete: 'off' } }}
            />
          </Box>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setAddOpen(false)} disabled={addPersonMutation.isPending}>Cancel</Button>
          <Button
            variant="contained" data-testid="new-person-save" disabled={addPersonMutation.isPending}
            onClick={() => { setAddTouched(true); if (!newNameError && !newPhoneError) addPersonMutation.mutate(); }}
          >
            Add person
          </Button>
        </DialogActions>
      </Dialog>

      <ConfirmDialog
        open={Boolean(removing)}
        title="Remove this name?"
        message={removing ? `Remove "${removing.billing_person_name || removing.name}" from the Billing Person Name list? Their orders, bills and customer record are kept, and the name comes back if you place a new order for them.` : ''}
        confirmLabel="Remove"
        loading={removePersonMutation.isPending}
        onConfirm={() => removing && removePersonMutation.mutate(removing.id)}
        onCancel={() => setRemoving(null)}
      />
    </Paper>
  );
}
