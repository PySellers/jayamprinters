import DashboardIcon from '@mui/icons-material/Dashboard';
// import PointOfSaleIcon from '@mui/icons-material/PointOfSale';
import PeopleIcon from '@mui/icons-material/People';
import PublicIcon from '@mui/icons-material/Public';
import DescriptionIcon from '@mui/icons-material/Description';
import AssignmentIcon from '@mui/icons-material/Assignment';
import ReceiptIcon from '@mui/icons-material/Receipt';
import Inventory2Icon from '@mui/icons-material/Inventory2';
import WarehouseIcon from '@mui/icons-material/Warehouse';
import LocalShippingIcon from '@mui/icons-material/LocalShipping';
import ShoppingCartIcon from '@mui/icons-material/ShoppingCart';
import PriceChangeIcon from '@mui/icons-material/PriceChange';
import BarChartIcon from '@mui/icons-material/BarChart';
import AccountBalanceIcon from '@mui/icons-material/AccountBalance';
import ManageAccountsIcon from '@mui/icons-material/ManageAccounts';
import TuneIcon from '@mui/icons-material/Tune';
import HistoryIcon from '@mui/icons-material/History';
import SwapVertIcon from '@mui/icons-material/SwapVert';
import EngineeringIcon from '@mui/icons-material/Engineering';
import ViewKanbanIcon from '@mui/icons-material/ViewKanban';
import { mastersConfig } from '../../api/mastersApi';
import type { UserRole } from '../../types/common';

export interface NavItem {
  label: string;
  path: string;
  icon: React.ComponentType;
  /** Omit for "any logged-in role". Admin can always see everything regardless. */
  roles?: UserRole[];
  /** show a number next to the label: the employee's open tasks, or website orders not yet entered */
  badge?: 'myWork' | 'webOrders';
}

export const mainNavItems: NavItem[] = [
  { label: 'Dashboard', path: '/dashboard', icon: DashboardIcon },
  { label: 'Website Orders', path: '/website-orders', icon: PublicIcon, roles: ['admin', 'accounts', 'counter'], badge: 'webOrders' },
  // { label: 'Billing Counter', path: '/billing-counter', icon: PointOfSaleIcon },
  { label: 'Customers', path: '/customers', icon: PeopleIcon },
  { label: 'Quotations', path: '/quotations', icon: DescriptionIcon },
  { label: 'My Work', path: '/my-work', icon: EngineeringIcon, badge: 'myWork' },
  { label: 'Job Cards', path: '/job-cards', icon: AssignmentIcon },
  { label: 'Production', path: '/production', icon: ViewKanbanIcon },
  { label: 'Work Log', path: '/work-log', icon: HistoryIcon, roles: ['admin', 'counter', 'production'] },
  { label: 'Invoices', path: '/invoices', icon: ReceiptIcon },
  { label: 'Products', path: '/products', icon: Inventory2Icon },
  { label: 'Pricing Setup', path: '/pricing-setup', icon: PriceChangeIcon, roles: ['admin'] },
  { label: 'Purchases', path: '/purchases', icon: ShoppingCartIcon, roles: ['admin', 'accounts'] },
  { label: 'Inventory', path: '/inventory', icon: WarehouseIcon },
  { label: 'Outsource', path: '/outsource', icon: LocalShippingIcon, roles: ['admin', 'accounts', 'counter', 'production'] },
  { label: 'Cash Ledger', path: '/cash-ledger', icon: AccountBalanceIcon, roles: ['admin', 'accounts'] },
  { label: 'Credit / Debit', path: '/credit-debit', icon: SwapVertIcon, roles: ['admin', 'accounts', 'counter'] },
  { label: 'Reports', path: '/reports', icon: BarChartIcon, roles: ['admin'] },
  { label: 'Users', path: '/users', icon: ManageAccountsIcon, roles: ['admin'] },
];

// Masters (printing types, machines, tax) are read-only for non-admins on the
// backend, and editing them is the whole point of this section, so it's
// hidden from the nav entirely for non-admin roles rather than shown as a
// read-only dead end.
export const mastersNavItems: NavItem[] = [
  ...mastersConfig.map((c) => ({ label: c.label, path: `/masters/${c.slug}`, icon: TuneIcon, roles: ['admin'] as UserRole[] })),
  { label: 'Tax', path: '/taxes', icon: TuneIcon, roles: ['admin'] },
  { label: 'HSN Codes', path: '/hsn-codes', icon: TuneIcon, roles: ['admin'] },
  { label: 'Work Centers', path: '/work-centers', icon: TuneIcon, roles: ['admin'] },
  { label: 'Workflows', path: '/workflows', icon: TuneIcon, roles: ['admin'] },
  { label: 'Company Details', path: '/company', icon: TuneIcon, roles: ['admin'] },
];
