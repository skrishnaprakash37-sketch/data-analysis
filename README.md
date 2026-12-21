# Sales Data Analysis

This project combines 12 monthly 2019 sales CSV files, cleans the data, calculates
monthly, product, city, and hourly performance, and generates charts with Pandas,
NumPy, and Matplotlib.

## Dataset

The source is the 2019 electronics sales dataset from
[Keith Galli's Pandas Data Science Tasks repository](https://github.com/KeithGalli/Pandas-Data-Science-Tasks/tree/master/SalesAnalysis/Sales_Data).
The monthly files are stored in `data/sales_monthly`.

## Run locally

```bash
python -m pip install -r requirements.txt
python sales_analysis.py
```

Outputs are written to `output/`:

- `cleaned_sales.csv`
- `monthly_sales.csv`
- `product_performance.csv`
- `city_sales.csv`
- `monthly_sales.png`
- `top_products.png`
- `sales_by_city.png`
- `sales_by_hour.png`
- `summary.json`
- `business_insights.md`

## Sales dashboard

Start a local web server from the project directory:

```bash
python -m http.server 5500
```

Open `http://localhost:5500` to view the dashboard. It loads
`output/cleaned_sales.csv` by default. Use **Upload dataset** to load another CSV;
the file is processed in the browser and refreshes the revenue, product, and city
views. Uploads need `Product`, `Quantity` (or `Quantity Ordered`), a date column
(`Date` or `Order Date`), and either `Price` (or `Price Each`) or `Sales`
(`Revenue`). A `City` column or `Purchase Address` is optional for market
breakdowns.

## Recommended LinkedIn post

Share the repository and a short summary: “I completed a Python sales analysis
project using Pandas, NumPy, and Matplotlib, combining 12 monthly datasets,
cleaning data, and identifying revenue trends by month, product, city, and hour.”
