import { useEffect, useState, type ReactNode } from "react";
import {
  LayoutDashboard,
  ShoppingCart,
  Package,
  Tags,
  HandCoins,
  ReceiptText,
  Boxes,
  Users,
  ContactRound,
  Wallet,
  ChartNoAxesCombined,
  DatabaseBackup,
  Settings,
  LogOut,
  Store,
  ChevronRight,
  ShieldCheck,
  LockKeyhole,
  CircleHelp,
  PanelLeftClose,
  PanelLeftOpen,
} from "lucide-react";
import { api, Field, Form, State, Toast, useApp } from "./lib";
import storeLogo from "./Images/LogoSaleem.png";
import DigitalClock from "./components/DigitalClock";
import BismillahBanner from "./components/BismillahBanner";
import SessionGuard from "./components/SessionGuard";
import Dashboard from "./pages/Dashboard";
import POS from "./pages/POS";
import { Products, Categories, Parties } from "./pages/Catalog";
import { Sales, Inventory } from "./pages/Transactions";
import Udhar from "./pages/Udhar";
import {
  ExpensesCash,
  Reports,
  SettingsPage,
  Backups,
} from "./pages/Management";
const groups = [
  {
    label: "WORKSPACE",
    items: [
      ["Dashboard", LayoutDashboard],
      ["POS / New Sale", ShoppingCart],
    ],
  },
  {
    label: "STORE MANAGEMENT",
    items: [
      ["Products", Package],
      ["Categories", Tags],
      ["Udhar / Loans", HandCoins],
      ["Sales History", ReceiptText],
      ["Inventory & Expiry", Boxes],
      ["Customers", Users],
      ["Suppliers", ContactRound],
    ],
  },
  {
    label: "FINANCE & SYSTEM",
    items: [
      ["Expenses & Cash", Wallet],
      ["Reports", ChartNoAxesCombined],
      ["Backup & Restore", DatabaseBackup],
      ["Settings", Settings],
    ],
  },
] as const;

export default function App() {
  const { user, page, setUser, navigate, revision } = useApp();
  const [initialized, setInitialized] = useState<boolean>();
  const [error, setError] = useState("");
  const [collapsed, setCollapsed] = useState(false);
  const [help, setHelp] = useState(false);
  useEffect(() => {
    api("status")
      .then((v) => {
        setInitialized(v.initialized);
        if (v.user) setUser(v.user);
      })
      .catch((e) => setError(e.message));
  }, []);
  useEffect(() => {
    if (user)
      api("catalog")
        .then((value) => useApp.setState({ preferences: value.settings }))
        .catch(() => {});
  }, [user?.id, revision]);
  if (error)
    return (
      <main className="auth-page">
        <div className="auth-card">
          <Store size={40} />
          <h1>Saleem Super Store</h1>
          <p>{error}</p>
          <p>
            Run <code>npm run dev</code> to open the desktop application.
          </p>
        </div>
      </main>
    );
  if (initialized === undefined)
    return (
      <State loading>
        <div />
      </State>
    );
  if (!user)
    return (
      <>
        <main className="auth-page">
          <aside className="auth-brand">
            <div className="brand brand-image">
              <img
                className="brand-logo"
                src={storeLogo}
                alt="Saleem Super Store"
              />
            </div>
            <div>
              <span className="eyebrow">YOUR STORE. SIMPLY MANAGED.</span>
              <BismillahBanner />
              <h1>
                A better day
                <br />
                at the counter.
              </h1>
              <p>
                Everything you need to run your store,
                <br />
                together in one dependable workspace.
              </p>
              <div className="auth-features">
                <span>
                  <ShoppingCart size={20} />
                  Fast, simple billing
                </span>
                <span>
                  <Boxes size={20} />
                  Stock that stays in sync
                </span>
                <span>
                  <ShieldCheck size={20} />
                  Your data, on your computer
                </span>
              </div>
            </div>
            <small>Built for the way your store works.</small>
          </aside>
          <section className="auth-right">
            <div className="auth-card">
              <span className="auth-lock">
                <LockKeyhole size={25} />
              </span>
              <h2>
                {initialized ? "Welcome back" : "Let’s set up your store"}
              </h2>
              <p>
                {initialized
                  ? "Sign in to your Saleem Super Store workspace."
                  : "Create your administrator account to get started."}
              </p>
              <Form
                submit={
                  initialized ? "Sign in" : "Create administrator account"
                }
                onSubmit={async (f) => {
                  const u = await api(initialized ? "login" : "setup", {
                    username: f.get("username"),
                    password: f.get("password"),
                    name: f.get("name") || "Administrator",
                  });
                  setInitialized(true);
                  setUser(u);
                }}
              >
                {!initialized && (
                  <Field label="Your name" name="name" required />
                )}
                <Field label="Username" name="username" required />
                <Field
                  label="Password"
                  name="password"
                  type="password"
                  required
                  help={
                    !initialized
                      ? "Use a password or passphrase with at least 12 characters. There is no default password."
                      : undefined
                  }
                />
              </Form>
              <div className="auth-offline">
                <ShieldCheck size={16} />
                Works entirely offline. Your data stays here.
              </div>
            </div>
            <footer className="auth-copyright">
              <span>Saleem Super Store · Store Management System</span>
              <span className="auth-developer">
                Developed by <strong>Devzone System</strong>
              </span>
            </footer>
          </section>
        </main>
        <Toast />
      </>
    );
  const activePage = user.role === "cashier" ? "POS / New Sale" : page;
  const navigation = groups
    .map((group) => ({
      ...group,
      items: group.items.filter(
        ([name]) => user.role === "admin" || name === "POS / New Sale",
      ),
    }))
    .filter((group) => group.items.length > 0);
  const pages: Record<string, ReactNode> = {
    Dashboard: <Dashboard />,
    "POS / New Sale": <POS />,
    Products: <Products />,
    Categories: <Categories />,
    "Udhar / Loans": <Udhar />,
    "Sales History": <Sales />,
    "Inventory & Expiry": <Inventory />,
    Customers: <Parties kind="customer" />,
    Suppliers: <Parties kind="supplier" />,
    "Expenses & Cash": <ExpensesCash />,
    Reports: <Reports />,
    "Backup & Restore": <Backups />,
    Settings: <SettingsPage />,
  };
  return (
    <div className={`app ${collapsed ? "collapsed" : ""}`}>
      <SessionGuard />
      <aside className="sidebar">
        <div className="brand brand-image">
          <img
            className="brand-logo"
            src={storeLogo}
            alt="Saleem Super Store"
          />
        </div>
        <nav>
          {navigation.map((group) => (
            <div className="nav-group" key={group.label}>
              <h4>{group.label}</h4>
              {group.items.map(([name, Icon]) => (
                <button
                  title={name}
                  key={name}
                  className={activePage === name ? "active" : ""}
                  onClick={() => navigate(name)}
                >
                  <Icon size={19} />
                  <span>{name}</span>
                  {activePage === name && (
                    <ChevronRight className="nav-chevron" size={15} />
                  )}
                </button>
              ))}
            </div>
          ))}
        </nav>
        <div className="sidebar-bottom">
          <div className="local-data">
            <ShieldCheck size={20} />
            <div>
              <b>Safely stored, locally</b>
              <small>No internet required</small>
            </div>
          </div>
          <button
            className="profile"
            onClick={async () => {
              await api("logout");
              setUser(null);
            }}
            title="Sign out"
          >
            <span className="avatar">
              {user.name
                .split(" ")
                .map((n) => n[0])
                .slice(0, 2)
                .join("")}
            </span>
            <span>
              <b>{user.name}</b>
              <small>
                {user.role === "admin" ? "Administrator" : "Cashier"}
              </small>
            </span>
            <LogOut size={17} />
          </button>
        </div>
      </aside>
      <main className="main">
        <header className="topbar">
          <div className="breadcrumbs">
            <button
              className="icon-btn"
              aria-label="Toggle sidebar"
              onClick={() => setCollapsed(!collapsed)}
            >
              {collapsed ? (
                <PanelLeftOpen size={19} />
              ) : (
                <PanelLeftClose size={19} />
              )}
            </button>
            <span>Workspace</span>
            <ChevronRight size={14} />
            <b>{activePage}</b>
          </div>
          <div className="topbar-right">
            <span className="offline">
              <span className="status-dot" />
              Offline ready
            </span>
            <DigitalClock />
            <button
              className="icon-btn"
              aria-label="Lock workspace"
              title="Lock workspace"
              onClick={async () => {
                try {
                  await api("session.lock");
                } catch {
                  // An already expired session is also returned to sign-in.
                } finally {
                  setUser(null);
                }
              }}
            >
              <LockKeyhole size={20} />
            </button>
            <button
              className="icon-btn"
              aria-label="Help"
              onClick={() => setHelp(!help)}
            >
              <CircleHelp size={20} />
            </button>
            <span className="avatar small">{user.name[0]}</span>
          </div>
        </header>
        <div className="page-content">
          {help && (
            <div className="info-banner">
              <CircleHelp size={20} />
              <div>
                <b>
                  {user.role === "cashier" ? "Cashier POS" : "Getting started"}
                </b>
                <p>
                  {user.role === "cashier" ? (
                    "Scan or search for products, check quantities, enter payment and complete the sale. Use Open register in POS and enter the starting cash before taking cash payments. Your products and stock are managed by the administrator. Discounts, price changes and khata sales follow the administrator's permissions."
                  ) : (
                    <>
                      Open a cash register in POS or Expenses & Cash, add
                      products and suppliers, then receive stock in Inventory &
                      Expiry. Track money lent and borrowed in Udhar / Loans.
                      Use POS to scan a barcode and press Enter. Configure an
                      external backup drive in Backup & Restore.
                    </>
                  )}
                </p>
              </div>
              <button className="btn" onClick={() => setHelp(false)}>
                Got it
              </button>
            </div>
          )}
          {pages[activePage]}
        </div>
        <footer className="app-footer">
          <span>Saleem Super Store</span>
          <span>
            <LockKeyhole size={12} />
            Local database · PKR
          </span>
        </footer>
      </main>
      <Toast />
    </div>
  );
}
