#!/usr/bin/env python3
"""Seed a Sho (bel-app) D1 sqlite file with realistic shop data at a given scale."""
import sqlite3, random, sys, time, os

db = sys.argv[1]
nprod = int(sys.argv[2]); ncust = int(sys.argv[3]); nsup = int(sys.argv[4]); ninv = int(sys.argv[5])
months = int(sys.argv[6]) if len(sys.argv) > 6 else 24
random.seed(1234)

con = sqlite3.connect(db)
con.execute('PRAGMA journal_mode=OFF'); con.execute('PRAGMA synchronous=OFF')
con.execute('PRAGMA cache_size=-40000')

OWNER = con.execute("SELECT id FROM users WHERE role='owner' LIMIT 1").fetchone()[0]
NOW = int(time.time() * 1000)

CATS = ['شواحن', 'سماعات', 'جرابات', 'شاشات', 'بطاريات', 'كابلات', 'باور بانك', 'إكسسوارات', 'أجهزة', 'صيانة']
BRANDS = ['سامسونج', 'شاومي', 'أنكر', 'أبل', 'ريلمي', 'أوبو', 'هواوي', 'تكنو', 'جوي', 'جرين ليون']
KINDS = ['شاحن', 'سماعة', 'جراب', 'شاشة حماية', 'بطارية', 'كابل', 'باور بانك', 'وصلة', 'محول', 'قاعدة']

t0 = time.time()
cur = con.cursor()

# products
prod = []
for i in range(nprod):
    cat = CATS[i % len(CATS)]
    name = f"{random.choice(BRANDS)} {random.choice(KINDS)} موديل {1000 + i % 9000}"
    cost = random.randint(3000, 900000)            # piastres
    price = int(cost * random.uniform(1.15, 1.7))  # sell above buy (his rule)
    prod.append((f'p{i}', name, cat, f'B{200000 + i}', random.randint(0, 400), cost, price, None, NOW - (nprod - i) * 60000))
cur.executemany("INSERT INTO products (id,name,category,barcode,qty,cost,price,low_at,created_at) VALUES (?,?,?,?,?,?,?,?,?)", prod)

# parties
parties = []
for i in range(ncust):
    parties.append((f'c{i}', 'customer', f'عميل {i+1:06d}', NOW - (ncust - i) * 30000, f'010{10000000 + i:08d}', 0))
for i in range(nsup):
    parties.append((f's{i}', 'supplier', f'مورد {i+1:05d}', NOW - (nsup - i) * 60000, f'011{10000000 + i:08d}', 0))
cur.executemany("INSERT INTO parties (id,kind,name,created_at,phone,no_credit) VALUES (?,?,?,?,?,?)", parties)

span = months * 30 * 86400000
sales, debts, pays = [], [], []
inv_no = 0
line_id = 0
debt_i = 0
pay_i = 0
for i in range(ninv):
    inv_no += 1
    ts = NOW - int(span * (1 - (i / max(1, ninv)) ** 0.85)) - random.randint(0, 3600000)
    r = random.random()
    method = 'cash' if r < 0.68 else ('credit' if r < 0.9 else 'vodafone')
    if method == 'credit':
        cust = f'عميل {random.randint(1, ncust):06d}'
    else:
        cust = 'زبون نقدي' if random.random() < 0.7 else f'عميل {random.randint(1, ncust):06d}'
    nl = 1 if random.random() < 0.55 else (2 if random.random() < 0.75 else 3)
    total_inv = 0
    for k in range(nl):
        p = prod[random.randrange(nprod)]
        qty = 1 if random.random() < 0.85 else 2
        price = p[6]; cost = p[5]
        tot = price * qty
        total_inv += tot
        line_id += 1
        sales.append((f's{line_id}', p[0], p[1], qty, price, cost, 0, tot, cust, method, 0, OWNER, ts + k, f'inv{i}', inv_no))
    if method == 'credit' and random.random() < 0.6:
        debt_i += 1
        debts.append((f'd{debt_i}', cust, total_inv, 0, f'inv{i}', ts))
        if random.random() < 0.35:
            pay_i += 1
            pays.append((f'pay{pay_i}', f'd{debt_i}', cust, int(total_inv * 0.5), 'payment', ts + 86400000, None, None, None))

cur.executemany("""INSERT INTO sales (id,product_id,name,qty,price,cost,cost_unknown,total,customer,method,returned_qty,created_by,ts,invoice_id,inv_no)
                   VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)""", sales)
cur.executemany("INSERT INTO debts (id,customer,total,paid,sale_id,ts) VALUES (?,?,?,?,?,?)", debts)
cur.executemany("INSERT INTO payments (id,debt_id,customer,amount,kind,ts,ref,wallet,sale_id) VALUES (?,?,?,?,?,?,?,?,?)", pays)

# purchases: 1 per 25 invoices, 1-4 lines
npur = max(1, ninv // 25)
purch, plines = [], []
for i in range(npur):
    ts = NOW - int(span * (1 - i / npur)) - random.randint(0, 86400000)
    sup = f'مورد {random.randint(1, nsup):05d}'
    purch.append((f'pu{i}', sup, OWNER, ts, i + 1, 0))
    for k in range(random.randint(1, 4)):
        p = prod[random.randrange(nprod)]
        q = random.randint(1, 20)
        plines.append((f'pu{i}', k, p[0], p[1], q, p[5], p[5] * q, 0))
cur.executemany("INSERT INTO purchases (id,supplier,created_by,ts,inv_no,from_maint) VALUES (?,?,?,?,?,?)", purch)
cur.executemany("INSERT INTO purchase_lines (purchase_id,line_index,product_id,name,qty,cost,total,returned) VALUES (?,?,?,?,?,?,?,?)", plines)

# counters so new invoices continue numbering
con.execute("INSERT INTO counters (name,val) VALUES ('es',?) ON CONFLICT(name) DO UPDATE SET val=MAX(val,excluded.val)", (inv_no + 1,))
con.execute("INSERT INTO counters (name,val) VALUES ('ma',?) ON CONFLICT(name) DO UPDATE SET val=MAX(val,excluded.val)", (npur + 1,))
con.commit()
con.execute('ANALYZE')
con.commit()
print(f'seeded products={nprod} customers={ncust} suppliers={nsup} invoices={ninv} sale_lines={len(sales)} purchases={npur} debts={len(debts)} in {time.time()-t0:.1f}s')
print('db bytes:', os.path.getsize(db))
