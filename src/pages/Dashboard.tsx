import {
  ShoppingCart,
  Truck,
  TrendingUp,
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
  PageHeading,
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
export default function Dashboard() {
  const { data: d, error, loading } = useData("dashboard");
  const { user, navigate } = useApp();
  const [monthly, setMonthly] = useState(false);
  const [financeOpen, setFinanceOpen] = useState(false);
  const chart = d ? (monthly ? d.monthly : d.chart) : [];
  return (
    <>
      <PageHeading
        title="Store overview"
        subtitle={`Welcome back, ${user?.name.split(" ")[0]}. Here’s what’s happening at your store today.`}
        actions={
          <>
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
          </>
        }
      />
      <State loading={loading} error={error}>
        {d && (
          <>
            <div className="overview-label">
              TODAY AT A GLANCE <span>Live from your local records</span>
            </div>
            <div className="stats-grid">
              {[
                {
                  label: "Total sales",
                  value: money(d.sales),
                  detail: `${d.sale_count} completed transactions`,
                  icon: ShoppingCart,
                  color: "maroon",
                },
                {
                  label: "Total purchases",
                  value: money(d.purchases),
                  detail: "Stock received today",
                  icon: Truck,
                  color: "blue",
                },
              ].map((v) => (
                <section className="stat-card" key={v.label}>
                  <div>
                    <span>{v.label}</span>
                    <span className={`stat-icon ${v.color}`}>
                      <v.icon size={20} />
                    </span>
                  </div>
                  <h2>{v.value}</h2>
                  <p>{v.detail}</p>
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
                    {!d.products
                      ? "Add your products, add supplier companies, then receive stock before selling."
                      : !d.suppliers
                        ? "Your products are registered. Add the supplier companies you buy from, then receive their stock."
                        : "Your catalog is saved, but no products have sellable stock. Record the supplier purchase quantities and costs in Inventory & Expiry."}
                  </p>
                </div>
                <button
                  className="btn"
                  onClick={() =>
                    navigate(
                      !d.products
                        ? "Products"
                        : !d.suppliers
                          ? "Suppliers"
                          : "Inventory & Expiry",
                    )
                  }
                >
                  {!d.products
                    ? "Add products"
                    : !d.suppliers
                      ? "Add suppliers"
                      : "Receive stock"}
                  <Plus size={17} />
                </button>
              </div>
            )}
            <div className="dashboard-main-grid">
              <Section
                title="Sales overview"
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
                    </button>
                    <i />
                    Sales revenue
                  </span>
                }
              >
                <div className="chart-summary">
                  <strong>
                    {money(chart.reduce((s: number, r: Row) => s + r.sales, 0))}
                  </strong>
                  <span>{monthly ? "Last 12 months" : "Last 30 days"}</span>
                </div>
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
                    <Empty
                      title="Your sales story starts here"
                      detail="Complete a sale to see your daily sales trend."
                    />
                  )}
                </div>
              </Section>
              <Section
                title="Inventory attention"
                subtitle="Keep your shelves in good shape"
                actions={
                  <span className="alert-icon">
                    <AlertTriangle size={19} />
                  </span>
                }
              >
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
    </>
  );
}
function ShieldIcon() {
  return <span className="status-dot" />;
}
