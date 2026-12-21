from pathlib import Path
import json

import matplotlib.pyplot as plt
import numpy as np
import pandas as pd


PROJECT_DIR = Path(__file__).resolve().parent
DATA_DIR = PROJECT_DIR / "data" / "sales_monthly"
OUTPUT_DIR = PROJECT_DIR / "output"


def load_and_clean_sales(data_dir: Path) -> pd.DataFrame:
    csv_files = sorted(data_dir.glob("Sales_*.csv"))
    if not csv_files:
        raise FileNotFoundError(f"No Sales_*.csv files found in {data_dir}")

    frames = [pd.read_csv(path) for path in csv_files]
    sales = pd.concat(frames, ignore_index=True)

    sales = sales.dropna(how="all")
    sales = sales.drop_duplicates()
    sales = sales[
        (sales["Order ID"].astype(str).str.strip() != "Order ID")
        & sales["Order ID"].notna()
    ].copy()

    sales["Quantity Ordered"] = pd.to_numeric(
        sales["Quantity Ordered"], errors="coerce"
    )
    sales["Price Each"] = pd.to_numeric(sales["Price Each"], errors="coerce")
    sales["Order Date"] = pd.to_datetime(
        sales["Order Date"], format="%m/%d/%y %H:%M", errors="coerce"
    )

    required_values = ["Quantity Ordered", "Price Each", "Order Date", "Purchase Address"]
    sales = sales.dropna(subset=required_values)
    sales = sales[
        (sales["Quantity Ordered"] > 0)
        & (sales["Price Each"] >= 0)
    ].copy()

    sales["Sales"] = sales["Quantity Ordered"] * sales["Price Each"]
    sales["Month"] = sales["Order Date"].dt.month
    sales["Month Name"] = sales["Order Date"].dt.strftime("%b")
    sales["Hour"] = sales["Order Date"].dt.hour
    sales["City"] = (
        sales["Purchase Address"]
        .str.extract(r", ([^,]+), [A-Z]{2} ")
        .iloc[:, 0]
    )

    return sales


def analyze(sales: pd.DataFrame) -> dict:
    monthly = (
        sales.groupby(["Month", "Month Name"], sort=True)["Sales"]
        .sum()
        .reset_index()
        .sort_values("Month")
    )
    product = (
        sales.groupby("Product")
        .agg(Quantity=("Quantity Ordered", "sum"), Revenue=("Sales", "sum"))
        .sort_values("Revenue", ascending=False)
    )
    city = (
        sales.groupby("City")["Sales"]
        .sum()
        .sort_values(ascending=False)
    )
    hourly = sales.groupby("Hour")["Sales"].sum()

    return {
        "monthly": monthly,
        "product": product,
        "city": city,
        "hourly": hourly,
        "total_revenue": float(sales["Sales"].sum()),
        "total_units": int(sales["Quantity Ordered"].sum()),
        "order_count": int(sales["Order ID"].nunique()),
    }


def create_charts(results: dict) -> None:
    OUTPUT_DIR.mkdir(parents=True, exist_ok=True)
    plt.style.use("seaborn-v0_8-whitegrid")

    monthly = results["monthly"]
    fig, ax = plt.subplots(figsize=(11, 6))
    ax.plot(monthly["Month Name"], monthly["Sales"], marker="o", linewidth=2)
    ax.set_title("Monthly Sales Revenue - 2019")
    ax.set_xlabel("Month")
    ax.set_ylabel("Revenue (USD)")
    ax.yaxis.set_major_formatter(lambda value, _: f"${value / 1_000_000:.1f}M")
    ax.grid(axis="y", alpha=0.25)
    fig.tight_layout()
    fig.savefig(OUTPUT_DIR / "monthly_sales.png", dpi=150)
    plt.close(fig)

    product = results["product"]
    fig, ax = plt.subplots(figsize=(11, 7))
    product["Revenue"].head(10).sort_values().plot.barh(ax=ax, color="#4C78A8")
    ax.set_title("Top 10 Products by Revenue")
    ax.set_xlabel("Revenue (USD)")
    ax.xaxis.set_major_formatter(lambda value, _: f"${value / 1_000:.0f}K")
    fig.tight_layout()
    fig.savefig(OUTPUT_DIR / "top_products.png", dpi=150)
    plt.close(fig)

    city = results["city"]
    fig, ax = plt.subplots(figsize=(11, 6))
    city.plot.bar(ax=ax, color="#F58518")
    ax.set_title("Sales Revenue by City")
    ax.set_xlabel("City")
    ax.set_ylabel("Revenue (USD)")
    ax.yaxis.set_major_formatter(lambda value, _: f"${value / 1_000:.0f}K")
    ax.tick_params(axis="x", rotation=35)
    fig.tight_layout()
    fig.savefig(OUTPUT_DIR / "sales_by_city.png", dpi=150)
    plt.close(fig)

    hourly = results["hourly"]
    fig, ax = plt.subplots(figsize=(11, 6))
    ax.plot(hourly.index, hourly.values, marker="o", color="#54A24B")
    ax.set_title("Sales Revenue by Hour")
    ax.set_xlabel("Hour of Day")
    ax.set_ylabel("Revenue (USD)")
    ax.set_xticks(np.arange(0, 24))
    ax.grid(alpha=0.25)
    fig.tight_layout()
    fig.savefig(OUTPUT_DIR / "sales_by_hour.png", dpi=150)
    plt.close(fig)


def write_reports(sales: pd.DataFrame, results: dict) -> None:
    OUTPUT_DIR.mkdir(parents=True, exist_ok=True)
    sales.to_csv(OUTPUT_DIR / "cleaned_sales.csv", index=False)
    results["monthly"].to_csv(OUTPUT_DIR / "monthly_sales.csv", index=False)
    results["product"].to_csv(OUTPUT_DIR / "product_performance.csv")
    results["city"].rename("Sales").to_csv(OUTPUT_DIR / "city_sales.csv")

    top_month = results["monthly"].loc[
        results["monthly"]["Sales"].idxmax()
    ]
    top_product = results["product"].index[0]
    top_product_revenue = results["product"]["Revenue"].iloc[0]
    top_city = results["city"].index[0]
    top_city_revenue = results["city"].iloc[0]
    top_hour = int(results["hourly"].idxmax())

    summary = {
        "total_revenue": results["total_revenue"],
        "total_units": results["total_units"],
        "order_count": results["order_count"],
        "top_month": str(top_month["Month Name"]),
        "top_month_revenue": float(top_month["Sales"]),
        "top_product": top_product,
        "top_product_revenue": float(top_product_revenue),
        "top_city": top_city,
        "top_city_revenue": float(top_city_revenue),
        "top_hour": top_hour,
    }
    (OUTPUT_DIR / "summary.json").write_text(
        json.dumps(summary, indent=2), encoding="utf-8"
    )

    with (OUTPUT_DIR / "business_insights.md").open("w", encoding="utf-8") as report:
        report.write("# Sales Analysis Business Insights\n\n")
        report.write(f"- **Total revenue:** ${summary['total_revenue']:,.2f}\n")
        report.write(f"- **Units sold:** {summary['total_units']:,}\n")
        report.write(f"- **Unique orders:** {summary['order_count']:,}\n")
        report.write(
            f"- **Best month:** {summary['top_month']} "
            f"(${summary['top_month_revenue']:,.2f})\n"
        )
        report.write(
            f"- **Top product by revenue:** {summary['top_product']} "
            f"(${summary['top_product_revenue']:,.2f})\n"
        )
        report.write(
            f"- **Top city:** {summary['top_city']} "
            f"(${summary['top_city_revenue']:,.2f})\n"
        )
        report.write(
            f"- **Strongest revenue hour:** {summary['top_hour']}:00\n"
        )


def main() -> None:
    sales = load_and_clean_sales(DATA_DIR)
    results = analyze(sales)
    create_charts(results)
    write_reports(sales, results)

    print(f"Analyzed {len(sales):,} valid sales records.")
    print(f"Total revenue: ${results['total_revenue']:,.2f}")


if __name__ == "__main__":
    main()
