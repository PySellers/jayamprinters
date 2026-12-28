import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { AuthProvider } from './context/AuthContext';
import ProtectedRoute from './components/ProtectedRoute';
import Layout from './components/layout/Layout';
import Login from './pages/Login';
import Dashboard from './pages/Dashboard';
import Customers from './pages/Customers';
import Quotations from './pages/Quotations';
import QuotationCreate from './pages/QuotationCreate';
import QuotationDetail from './pages/QuotationDetail';
import JobCards from './pages/JobCards';
import JobCardSheet from './pages/JobCardSheet';
import Invoices from './pages/Invoices';
import InvoiceDetail from './pages/InvoiceDetail';
import Products from './pages/Products';
import Taxes from './pages/Taxes';
import HsnCodes from './pages/HsnCodes';
import Outsource from './pages/Outsource';
import MyWork from './pages/MyWork';
import ProductionBoard from './pages/ProductionBoard';
import JobWorkflow from './pages/JobWorkflow';
import WorkCenters from './pages/WorkCenters';
import Workflows from './pages/Workflows';
import CompanySettings from './pages/CompanySettings';
import PricingSetup from './pages/PricingSetup';
import PriceMatrix from './pages/PriceMatrix';
import Reports from './pages/Reports';
import MasterTable from './components/masters/MasterTable';
import Users from './pages/Users';
import Purchases from './pages/Purchases';
import Inventory from './pages/Inventory';
import CashLedger from './pages/CashLedger';
import CreditDebit from './pages/CreditDebit';
import BillingCounter from './pages/BillingCounter';
import WorkLog from './pages/WorkLog';
import Profile from './pages/Profile';
import Manual from './pages/Manual';
import Contacts from './pages/Contacts';
import WebsiteOrders from './pages/WebsiteOrders';
import About from './pages/About';

export default function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <Routes>
          <Route path="/login" element={<Login />} />
          <Route
            path="/billing-counter"
            element={
              <ProtectedRoute>
                <BillingCounter />
              </ProtectedRoute>
            }
          />
          <Route
            path="/"
            element={
              <ProtectedRoute>
                <Layout />
              </ProtectedRoute>
            }
          >
            <Route index element={<Navigate to="/dashboard" replace />} />
            <Route path="dashboard" element={<Dashboard />} />
            <Route path="customers" element={<Customers />} />
            <Route
              path="website-orders"
              element={
                <ProtectedRoute roles={['admin', 'accounts', 'counter']}>
                  <WebsiteOrders />
                </ProtectedRoute>
              }
            />
            <Route path="quotations" element={<Quotations />} />
            <Route path="quotations/new" element={<QuotationCreate />} />
            <Route path="quotations/:id" element={<QuotationDetail />} />
            <Route path="job-cards" element={<JobCards />} />
            <Route path="job-cards/:id" element={<JobCardSheet />} />
            <Route path="job-cards/:id/track" element={<JobWorkflow />} />
            <Route path="profile" element={<Profile />} />
            <Route path="manual" element={<Manual />} />
            <Route path="contacts" element={<Contacts />} />
            <Route path="about" element={<About />} />
            <Route path="my-work" element={<MyWork />} />
            <Route path="production" element={<ProductionBoard />} />
            <Route
              path="work-log"
              element={
                <ProtectedRoute roles={['admin', 'counter', 'production']}>
                  <WorkLog />
                </ProtectedRoute>
              }
            />
            <Route
              path="work-centers"
              element={
                <ProtectedRoute roles={['admin']}>
                  <WorkCenters />
                </ProtectedRoute>
              }
            />
            <Route
              path="workflows"
              element={
                <ProtectedRoute roles={['admin']}>
                  <Workflows />
                </ProtectedRoute>
              }
            />
            <Route path="invoices" element={<Invoices />} />
            <Route path="invoices/:id" element={<InvoiceDetail />} />
            <Route path="products" element={<Products />} />
            <Route path="products/:productId/price-matrix" element={<PriceMatrix />} />
            <Route
              path="pricing-setup"
              element={
                <ProtectedRoute roles={['admin']}>
                  <PricingSetup />
                </ProtectedRoute>
              }
            />
            <Route
              path="reports"
              element={
                <ProtectedRoute roles={['admin']}>
                  <Reports />
                </ProtectedRoute>
              }
            />
            <Route
              path="taxes"
              element={
                <ProtectedRoute roles={['admin']}>
                  <Taxes />
                </ProtectedRoute>
              }
            />
            <Route
              path="hsn-codes"
              element={
                <ProtectedRoute roles={['admin']}>
                  <HsnCodes />
                </ProtectedRoute>
              }
            />
            <Route
              path="company"
              element={
                <ProtectedRoute roles={['admin']}>
                  <CompanySettings />
                </ProtectedRoute>
              }
            />
            <Route
              path="masters/:slug"
              element={
                <ProtectedRoute roles={['admin']}>
                  <MasterTable />
                </ProtectedRoute>
              }
            />
            <Route
              path="users"
              element={
                <ProtectedRoute roles={['admin']}>
                  <Users />
                </ProtectedRoute>
              }
            />
            <Route
              path="purchases"
              element={
                <ProtectedRoute roles={['admin', 'accounts']}>
                  <Purchases />
                </ProtectedRoute>
              }
            />
            <Route path="inventory" element={<Inventory />} />
            <Route
              path="outsource"
              element={
                <ProtectedRoute roles={['admin', 'accounts', 'counter', 'production']}>
                  <Outsource />
                </ProtectedRoute>
              }
            />
            <Route
              path="cash-ledger"
              element={
                <ProtectedRoute roles={['admin', 'accounts']}>
                  <CashLedger />
                </ProtectedRoute>
              }
            />
            <Route
              path="credit-debit"
              element={
                <ProtectedRoute roles={['admin', 'accounts', 'counter']}>
                  <CreditDebit />
                </ProtectedRoute>
              }
            />
            <Route path="*" element={<Navigate to="/dashboard" replace />} />
          </Route>
          <Route path="*" element={<Navigate to="/dashboard" replace />} />
        </Routes>
      </AuthProvider>
    </BrowserRouter>
  );
}