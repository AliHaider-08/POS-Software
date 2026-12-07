import {
  ShoppingCart,
  Truck,
  Wallet,
  Package,
  Users,
  ContactRound,
  AlertTriangle,
  ArrowUpRight,
  CalendarDays,
  Plus,
  ReceiptText,
  Clock3,
  ChevronRight,
  ShoppingBasket,
  ChartNoAxesCombined,
  Bell,
  ArrowRight,
  ChevronDown,
} from "lucide-react";
import {
  AreaChart,
  Area,
  CartesianGrid,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
} from "recharts";
import {
  Badge,
  Empty,
  money,
  qty,
  Section,
  State,
  Table,
  useApp,
  useData,
} from "../lib";
import type { Row } from "../../shared/types";
import { useState } from "react";
import PrivateFinances from "../components/PrivateFinances";
import dashboardCart from "../Images/dashboard-cart.png";
export default function Dashboard() {
  const { data: d, error, loading } = useData("dashboard");
  const { user, navigate } = useApp();
  const [monthly, setMonthly] = useState(false);
  const [financeOpen, setFinanceOpen] = useState(false);
  const chart = d ? (monthly ? d.monthly : d.chart) : [];
  return (
    <div className="dashboard-redesign">
      <h1 className="dashboard-page-title">Store overview</h1>
      <section className="dashboard-welcome" aria-label="Welcome to your store">
        <svg
          className="dashboard-welcome-waves"
          viewBox="0 0 1200 240"
          preserveAspectRatio="none"
          aria-hidden="true"
        >
          <path d="M300 240C600 110 810 180 980 0H1200V240Z" fill="#f8cfe0" />
          <path d="M520 240C710 25 820 265 1120 0H1200V240Z" fill="#be1850" />
          <path d="M580 240C740 65 860 300 1200 0V240Z" fill="#850329" />
          <path d="M670 240C880 110 930 290 1200 100V240Z" fill="#a90840" />
        </svg>
        <div className="dashboard-welcome-copy">
          <p className="dashboard-greeting">Welcome back,</p>
          <h2>
            {user?.name.split(" ")[0]}! <span aria-hidden="true">👋</span>
          </h2>
          <p>Here’s what’s happening at your store today.</p>
          <div className="dashboard-welcome-actions">
            <span className="date-chip">
              <CalendarDays size={17} />
              {new Date().toLocaleDateString("en-PK", {
                day: "numeric",
                month: "short",
                year: "numeric",
              })}
            </span>
            <button
              className="btn primary"
              onClick={() => navigate("POS / New Sale")}
            >
              <Plus size={18} />
              New sale
            </button>
          </div>
        </div>
        <img className="dashboard-welcome-cart" src={dashboardCart} alt="" />
      </section>
      <State loading={loading} error={error}>
        {d && (
          <>
            <div className="stats-grid dashboard-stats">
              {[
                {
                  label: "Total sales",
                  value: money(d.sales),
                  detail: `${d.sale_count} ${d.sale_count === 1 ? "sale" : "sales"} today`,
                  icon: ShoppingCart,
                  color: "maroon",
                  page: "Sales History",
                },
                {
                  label: "Total purchases",
                  value: money(d.purchases),
                  detail: "Stock received today",
                  icon: Truck,
                  color: "blue",
                  page: "Purchases",
                },
              ].map((v) => (
                <section className="stat-card dashboard-stat" key={v.label}>
                  <span className={`stat-icon ${v.color}`}>
                    <v.icon size={33} aria-hidden="true" />
                  </span>
                  <div className="dashboard-stat-copy">
                    <span>{v.label}</span>
                    <h2>{v.value}</h2>
                    <p>{v.detail}</p>
                  </div>
                  <button
                    className="dashboard-stat-link"
                    aria-label={`View ${v.page.toLowerCase()}`}
                    onClick={() => navigate(v.page)}
                  >
                    <ChevronRight size={20} aria-hidden="true" />
                  </button>
                </section>
              ))}
              <PrivateFinances
                open={financeOpen}
                onOpen={() => setFinanceOpen(true)}
                onClose={() => setFinanceOpen(false)}
              />
            </div>
            {!d.stocked_products && (
              <div className="setup-banner">
                <div className="setup-icon">
                  <ShoppingBasket size={27} />
                </div>
                <div>
                  <h3>
                    {!d.products
                      ? "Your store is ready for its first product"
                      : "Receive stock before your next sale"}
                  </h3>
                  <p>
                    Start in Purchases → New purchase. Select or add the
                    supplier and save the bill, then open it and select Add to
                    inventory. Receive stock is also available for goods being
                    purchased and received together.
                  </p>
                </div>
                <button
                  className="btn primary"
                  onClick={() => navigate("Purchases")}
                >
                  New purchase
                  <Plus size={17} />
                </button>
                <button
                  className="btn"
                  onClick={() => navigate("Inventory & Expiry")}
                >
                  Receive stock
                  <Plus size={17} />
                </button>
              </div>
            )}
            <div className="dashboard-main-grid">
              <Section
                title="Sales overview"
                icon={<ChartNoAxesCombined size={27} aria-hidden="true" />}
                subtitle={
                  monthly
                    ? "Monthly net sales across the last 12 months"
                    : "Daily net sales across the last 30 days"
                }
                actions={
                  <span className="chart-legend">
                    <button
                      className="text-btn"
                      onClick={() => setMonthly(!monthly)}
                    >
                      {monthly ? "Show daily" : "Show monthly"}
                      <ChevronDown size={17} aria-hidden="true" />
                    </button>
                  </span>
                }
              >
                {chart.length > 0 && (
                  <div className="chart-summary">
                    <strong>
                      {money(
                        chart.reduce((s: number, r: Row) => s + r.sales, 0),
                      )}
                    </strong>
                    <span>{monthly ? "Last 12 months" : "Last 30 days"}</span>
                  </div>
                )}
                <div className="sales-chart">
                  {chart.length ? (
                    <ResponsiveContainer width="100%" height="100%">
                      <AreaChart
                        data={chart}
                        margin={{ top: 10, right: 25, left: 5, bottom: 5 }}
                      >
                        <defs>
                          <linearGradient
                            id="salesFill"
                            x1="0"
                            y1="0"
                            x2="0"
                            y2="1"
                          >
                            <stop
                              offset="0%"
                              stopColor="#963E53"
                              stopOpacity={0.2}
                            />
                            <stop
                              offset="100%"
                              stopColor="#963E53"
                              stopOpacity={0.01}
                            />
                          </linearGradient>
                        </defs>
                        <CartesianGrid
                          strokeDasharray="3 4"
                          vertical={false}
                          stroke="#eee7e9"
                        />
                        <XAxis
                          dataKey="date"
                          tickFormatter={(v) => v.slice(5)}
                          axisLine={false}
                          tickLine={false}
                          tick={{ fontSize: 12 }}
                        />
                        <YAxis
                          tickFormatter={(v) => `${v / 100000}k`}
                          axisLine={false}
                          tickLine={false}
                          tick={{ fontSize: 12 }}
                        />
                        <Tooltip formatter={(v) => money(Number(v))} />
                        <Area
                          type="monotone"
                          dataKey="sales"
                          stroke="#702638"
                          strokeWidth={2.5}
                          fill="url(#salesFill)"
                        />
                      </AreaChart>
                    </ResponsiveContainer>
                  ) : (
                    <div className="dashboard-chart-empty">
                      <ChartNoAxesCombined
                        size={76}
                        strokeWidth={2.8}
                        aria-hidden="true"
                      />
                      <h3>No sales data yet</h3>
                      <p>Start making sales to see your report here.</p>
                    </div>
                  )}
                </div>
              </Section>
              <Section
                title="Inventory attention"
                icon={<Package size={27} aria-hidden="true" />}
                subtitle="Keep your shelves in good shape"
                actions={
                  <span className="alert-icon">
                    <Bell size={25} aria-hidden="true" />
                  </span>
                }
              >
                <div className="dashboard-attention-intro">
                  <span>
                    <AlertTriangle size={24} aria-hidden="true" />
                  </span>
                  <strong>Keep your shelves in good shape</strong>
                </div>
                <div className="attention-list">
                  {[
                    {
                      label: "Low-stock products",
                      count: d.lowStock.length,
                      desc: "At or below minimum stock",
                      tone: "amber",
                      key: "low",
                    },
                    {
                      label: "Expiring soon",
                      count: d.expiring.length,
                      desc: `Within the next ${d.expiry_days} days`,
                      tone: "amber",
                      key: "soon",
                    },
                    {
                      label: "Expired batches",
                      count: d.expired.length,
                      desc: "Automatically blocked from sale",
                      tone: "red",
                      key: "expired",
                    },
                  ].map((v) => (
                    <button
                      key={v.key}
                      onClick={() => navigate("Inventory & Expiry")}
                    >
                      <span className={`attention-symbol ${v.tone}`}>
                        <Package size={19} />
                      </span>
                      <span>
                        <b>{v.label}</b>
                        <small>{v.desc}</small>
                      </span>
                      <strong>{v.count}</strong>
                      <ChevronRight size={15} />
                    </button>
                  ))}
                </div>
                <div className="attention-footer">
                  <ShieldIcon />
                  <span>FEFO allocation is active</span>
                  <Badge tone="green">Protected</Badge>
                </div>
                <button
                  className="btn dashboard-products-link"
                  onClick={() => navigate("Products")}
                >
                  View products <ArrowRight size={17} aria-hidden="true" />
                </button>
              </Section>
            </div>
            <div className="mini-stats">
              {[
                {
                  name: "Active products",
                  n: d.products,
                  icon: Package,
                  page: "Products",
                },
                {
                  name: "Customers",
                  n: d.customers,
                  icon: Users,
                  page: "Customers",
                },
                {
                  name: "Suppliers",
                  n: d.suppliers,
                  icon: ContactRound,
                  page: "Suppliers",
                },
                {
                  name: "Today’s expenses",
                  n: money(d.expenses),
                  icon: Wallet,
                  page: "Expenses & Cash",
                },
                {
                  name: "Cash in register",
                  n: "Private · unlock",
                  icon: ReceiptText,
                  page: "Expenses & Cash",
                },
              ].map((v) => (
                <button
                  className="mini-stat"
                  key={v.name}
                  onClick={() =>
                    v.name === "Cash in register"
                      ? setFinanceOpen(true)
                      : navigate(v.page)
                  }
                >
                  <v.icon size={20} />
                  <div>
                    <small>{v.name}</small>
                    <b>{v.n}</b>
                  </div>
                  <ArrowUpRight size={15} />
                </button>
              ))}
            </div>
            <div className="dashboard-bottom-grid">
              <Section
                title="Recent transactions"
                subtitle="The latest activity at your counter"
                actions={
                  <button
                    className="text-btn"
                    onClick={() => navigate("Sales History")}
                  >
                    View all
                    <ChevronRight size={15} />
                  </button>
                }
              >
                <Table
                  rows={d.recent}
                  empty="No sales recorded yet"
                  columns={[
                    {
                      key: "invoice",
                      label: "Invoice",
                      render: (r) => (
                        <b className="invoice-text">{r.invoice}</b>
                      ),
                    },
                    {
                      key: "created_at",
                      label: "Time",
                      render: (r) => (
                        <span className="muted">
                          {r.created_at.slice(11, 16)}
                        </span>
                      ),
                    },
                    { key: "cashier", label: "Cashier" },
                    {
                      key: "payment_method",
                      label: "Payment",
                      render: (r) => <Badge>{r.payment_method}</Badge>,
                    },
                    {
                      key: "total",
                      label: "Amount",
                      render: (r) => <b>{money(r.total)}</b>,
                    },
                  ]}
                />
              </Section>
              <Section
                title="Top-selling products"
                subtitle="Based on your recorded sales"
              >
                <div className="top-products">
                  {d.top.length ? (
                    d.top.map((p: Row, i: number) => (
                      <div key={p.product_name}>
                        <span className="rank">{i + 1}</span>
                        <span>
                          <b>{p.product_name}</b>
                          <small>{qty(p.quantity)} units sold</small>
                        </span>
                        <strong>{money(p.revenue)}</strong>
                      </div>
                    ))
                  ) : (
                    <Empty
                      title="Find your bestsellers"
                      detail="Top products appear as your sales grow."
                    />
                  )}
                </div>
              </Section>
            </div>
            <Section
              title="Cashier activity today"
              subtitle="Every cashier uses this store's products and stock. Saved bills appear here under the account that completed the sale."
              actions={
                <button className="btn" onClick={() => navigate("Settings")}>
                  Open settings
                </button>
              }
            >
              <Table
                rows={d.cashier_activity || []}
                empty="Create a cashier account in Settings → User accounts"
                columns={[
                  {
                    key: "name",
                    label: "Cashier",
                    render: (r) => (
                      <span>
                        <b>{r.name}</b>
                        <small className="account-username">
                          @{r.username}
                        </small>
                      </span>
                    ),
                  },
                  {
                    key: "access",
                    label: "Access",
                    render: () => <Badge>POS only</Badge>,
                  },
                  { key: "sale_count", label: "Bills today" },
                  {
                    key: "sales",
                    label: "Net sales today",
                    render: (r) => money(r.sales),
                  },
                  {
                    key: "active",
                    label: "Account",
                    render: (r) => (
                      <Badge tone={r.active ? "green" : "neutral"}>
                        {r.active ? "Enabled" : "Disabled"}
                      </Badge>
                    ),
                  },
                ]}
              />
            </Section>
            <div className="dashboard-note">
              <Clock3 size={15} />
              All figures reflect saved transactions. Returns and recorded stock
              losses are included in today’s profit.
            </div>
          </>
        )}
      </State>
    </div>
  );
}
function ShieldIcon() {
  return <span className="status-dot" />;
}
