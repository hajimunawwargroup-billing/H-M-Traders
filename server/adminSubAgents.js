import { Type } from '@google/genai';

/**
 * Tool declaration catalog for H.M TRADERS Multi-Agent Orchestrator.
 * HARD PROHIBITION: Zero delete, remove, clear, or wipe tools exist anywhere here.
 */
const TOOL_DECLS = {
  // ---- Read / Deterministic Accounting Tools (15 total) ----
  search_products: {
    name: 'search_products',
    description:
      'Fuzzy search H.M TRADERS bilingual catalog (English, Roman Urdu, Urdu script, SKU/code). Returns exact product IDs, stockQty, trackQuantity, salePrice, purchasePrice, and defaultSaleDiscount (max 15).',
    parameters: {
      type: Type.OBJECT,
      properties: {
        query: { type: Type.STRING, description: 'Product name, SKU/code, or Urdu name.' },
        brand: { type: Type.STRING, description: 'Optional brand filter (e.g., PIPELAR, SONEX, ASI).' },
        inStockOnly: { type: Type.BOOLEAN, description: 'Set true to return only available stock items.' },
      },
      required: ['query'],
    },
  },
  find_zero_price_or_cost_products: {
    name: 'find_zero_price_or_cost_products',
    description:
      'Audit catalog products missing salePrice (0) or costPrice (0). Returns exact counts and top 20 items.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        brand: { type: Type.STRING, description: 'Optional brand filter.' },
        limit: { type: Type.NUMBER, description: 'Max items to return (default 20, max 20).' },
      },
    },
  },
  search_customers: {
    name: 'search_customers',
    description:
      'Search customer or supplier accounts by name, phone digits, city, or accountNo. Returns exact id, type, phone, udhaar/payable balance in PKR, and lastInvoiceDate (max 15).',
    parameters: {
      type: Type.OBJECT,
      properties: {
        query: { type: Type.STRING, description: 'Party name, phone digits, account number, or blank for highest balances.' },
        partyType: { type: Type.STRING, description: 'Filter: customer (default), supplier, or all.' },
      },
      required: ['query'],
    },
  },
  get_pnl_summary: {
    name: 'get_pnl_summary',
    description:
      'Compute exact PKR Profit & Loss summary for a date range: Total Sales, Sales Returns, COGS, Gross Profit, Gross Margin %, Expenses, Net Profit, and Cash vs Credit split.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        fromDate: { type: Type.STRING, description: 'Start date YYYY-MM-DD (defaults to 1st of current month).' },
        toDate: { type: Type.STRING, description: 'End date YYYY-MM-DD (defaults to today).' },
      },
    },
  },
  get_udhaar_aging: {
    name: 'get_udhaar_aging',
    description:
      'Compute FIFO overdue customer receivables aging across 30 / 60 / 90+ day buckets sorted by highest overdue exposure.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        minDaysOverdue: { type: Type.NUMBER, description: 'Minimum days overdue filter (default 1).' },
      },
    },
  },
  get_pdc_cash_forecast: {
    name: 'get_pdc_cash_forecast',
    description:
      'Forecast upcoming Pending post-dated cheques (PDCs) and expected cash inflow/outflow in PKR.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        daysAhead: { type: Type.NUMBER, description: 'Days ahead to include (default 30).' },
      },
    },
  },
  get_brand_profitability: {
    name: 'get_brand_profitability',
    description:
      'Compute brand-wise net revenue, COGS, gross profit, gross margin %, and unit volume (PIPELAR, SONEX, ASI, HM, SHAN, IFAN, CAPITAL CERAMICS, etc.).',
    parameters: {
      type: Type.OBJECT,
      properties: {
        fromDate: { type: Type.STRING, description: 'Optional start date YYYY-MM-DD.' },
        toDate: { type: Type.STRING, description: 'Optional end date YYYY-MM-DD.' },
      },
    },
  },
  get_dead_slow_stock: {
    name: 'get_dead_slow_stock',
    description:
      'Find unsold/slow-moving tracked products (trackQuantity != false and stockQty > 0) with exact blocked capital value in PKR.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        daysUnsold: { type: Type.NUMBER, description: 'Minimum days without sale (default 60).' },
      },
    },
  },
  search_invoices_and_returns: {
    name: 'search_invoices_and_returns',
    description:
      'Search recent sales invoices and sales returns by invoiceNo, customer name, or date range. Returns exact counts, totals, and top matching documents.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        query: { type: Type.STRING, description: 'Optional invoiceNo, returnNo, or customer name.' },
        fromDate: { type: Type.STRING, description: 'Optional start date YYYY-MM-DD.' },
        toDate: { type: Type.STRING, description: 'Optional end date YYYY-MM-DD.' },
      },
    },
  },
  get_purchases_summary: {
    name: 'get_purchases_summary',
    description:
      'Summarize recorded Supplier Purchase (Stock In) bills with exact count, PKR total, supplier breakdown, and recent bills.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        fromDate: { type: Type.STRING, description: 'Optional start date YYYY-MM-DD.' },
        toDate: { type: Type.STRING, description: 'Optional end date YYYY-MM-DD.' },
      },
    },
  },
  get_daily_cash_book: {
    name: 'get_daily_cash_book',
    description:
      'Compute exact daily Roznamcha Cash Book: Gross Sales, Discounts, Returns, Net Sales, Cash Collected, Credit/Udhaar, Opening/In/Out/Closing Cash in Hand.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        date: { type: Type.STRING, description: 'Target date YYYY-MM-DD (defaults to today).' },
      },
    },
  },
  get_field_visits_summary: {
    name: 'get_field_visits_summary',
    description:
      'Summarize field team GPS/manual visit check-ins: latest location per staff member, Google Maps link, and visited clients timeline.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        staffName: { type: Type.STRING, description: 'Optional staff name filter.' },
        city: { type: Type.STRING, description: 'Optional city filter.' },
        days: { type: Type.NUMBER, description: 'Lookback days window (default 7).' },
      },
    },
  },
  get_team_chat_digest: {
    name: 'get_team_chat_digest',
    description:
      'Digest recent Team Chat coordination messages across Market, Shop, and Office threads with unread counts.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        staffName: { type: Type.STRING, description: 'Optional staff name filter.' },
        role: { type: Type.STRING, description: 'Optional role filter: market, shop, or office.' },
      },
    },
  },
  get_pending_slips_and_bill_photos: {
    name: 'get_pending_slips_and_bill_photos',
    description:
      'List counts and details of pending Market Order Slips (orderSlips) and Staff Shared Bill Photos (billPhotoSubmissions).',
    parameters: {
      type: Type.OBJECT,
      properties: {},
    },
  },
  audit_staff_entries: {
    name: 'audit_staff_entries',
    description:
      'Audit office/shop/market entries: list pending approvals, excess discounts above defaultSaleDiscount, and zero-rate or negative-margin bills.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        fromDate: { type: Type.STRING, description: 'Optional start date YYYY-MM-DD.' },
        toDate: { type: Type.STRING, description: 'Optional end date YYYY-MM-DD.' },
      },
    },
  },

  // ---- Approval-Gated Write Proposal Tools (15 total, ZERO delete tools) ----
  propose_add_product: {
    name: 'propose_add_product',
    description:
      'Display a Confirmation Card to create a new product in the catalog. NEVER saves silently.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        code: { type: Type.STRING, description: 'Optional SKU/product code.' },
        name: { type: Type.STRING, description: 'English product name.' },
        urduName: { type: Type.STRING, description: 'Optional Urdu script product name.' },
        brand: { type: Type.STRING, description: 'Brand (e.g., PIPELAR, SONEX, ASI).' },
        category: { type: Type.STRING, description: 'Category (e.g., Pipes, Fittings, Conduit, Valves, Accessories).' },
        unit: { type: Type.STRING, description: 'Unit (Pcs, Length, Bundle, Box, Carton, Set, Feet, Kg).' },
        salePrice: { type: Type.NUMBER, description: 'Wholesale sale rate in PKR.' },
        costPrice: { type: Type.NUMBER, description: 'Purchase cost price in PKR.' },
        stockQty: { type: Type.NUMBER, description: 'Opening stock quantity.' },
        lowStockThreshold: { type: Type.NUMBER, description: 'Low-stock alert threshold (default 10).' },
        trackQuantity: { type: Type.BOOLEAN, description: 'Track stock quantity (default true).' },
      },
      required: ['name', 'salePrice'],
    },
  },
  propose_update_product: {
    name: 'propose_update_product',
    description:
      'Display a Confirmation Card showing before/after diff to update a single product price, cost, threshold, brand, or trackQuantity. NEVER saves silently. Call search_products first.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        productId: { type: Type.STRING, description: 'Exact product ID from search_products.' },
        salePrice: { type: Type.NUMBER, description: 'New sale rate in PKR.' },
        costPrice: { type: Type.NUMBER, description: 'New cost price in PKR.' },
        lowStockThreshold: { type: Type.NUMBER, description: 'New low stock threshold.' },
        brand: { type: Type.STRING, description: 'Updated brand.' },
        category: { type: Type.STRING, description: 'Updated category.' },
        unit: { type: Type.STRING, description: 'Updated unit.' },
        trackQuantity: { type: Type.BOOLEAN, description: 'Enable/disable stock tracking.' },
        defaultSaleDiscount: { type: Type.NUMBER, description: 'Updated default sale discount %.' },
      },
      required: ['productId'],
    },
  },
  propose_bulk_price_update: {
    name: 'propose_bulk_price_update',
    description:
      'Display a Confirmation Card for a bulk brand/category price update showing exact affected product count and sample before/after rates. NEVER saves silently.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        brand: { type: Type.STRING, description: 'Brand name or "All".' },
        category: { type: Type.STRING, description: 'Category name or "All".' },
        mode: {
          type: Type.STRING,
          description: 'percent_inc, percent_dec, fixed_inc, or fixed_dec.',
        },
        amount: { type: Type.NUMBER, description: 'Positive percentage or PKR delta.' },
        rounding: { type: Type.STRING, description: 'none (default), nearest_1, or nearest_5.' },
      },
      required: ['mode', 'amount'],
    },
  },
  propose_toggle_track_quantity: {
    name: 'propose_toggle_track_quantity',
    description:
      'Display a Confirmation Card to turn trackQuantity ON or OFF for a brand, category, or specific SKUs. NEVER saves silently.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        trackQuantity: { type: Type.BOOLEAN, description: 'Target value: true (ON) or false (OFF).' },
        brand: { type: Type.STRING, description: 'Optional brand scope.' },
        category: { type: Type.STRING, description: 'Optional category scope.' },
        productIds: {
          type: Type.ARRAY,
          items: { type: Type.STRING },
          description: 'Optional explicit product IDs.',
        },
      },
      required: ['trackQuantity'],
    },
  },
  propose_adjust_stock: {
    name: 'propose_adjust_stock',
    description:
      'Display a Confirmation Card showing current qty, delta, new qty, and reason before Admin approves a stock adjustment. NEVER mutates stock silently.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        productId: { type: Type.STRING, description: 'Exact product ID from search_products.' },
        deltaQty: { type: Type.NUMBER, description: 'Relative stock change (e.g., +10 or -5).' },
        newStockQty: { type: Type.NUMBER, description: 'Target absolute stock qty (alternative to deltaQty).' },
        reason: { type: Type.STRING, description: 'Clear operational reason for the adjustment.' },
      },
      required: ['productId', 'reason'],
    },
  },
  propose_sales_invoice: {
    name: 'propose_sales_invoice',
    description:
      'Display an interactive Sales Invoice Confirmation Card for Admin approval. NEVER saves silently. Call search_products (and search_customers when a customer is named) first. No GST/FBR tax.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        customerId: { type: Type.STRING, description: 'Exact customer ID from search_customers, or "walk-in".' },
        customerName: { type: Type.STRING, description: 'Customer or walk-in buyer name.' },
        customerPhone: { type: Type.STRING, description: 'Optional Pakistani phone number for WhatsApp.' },
        date: { type: Type.STRING, description: 'Optional invoice date YYYY-MM-DD.' },
        termsDays: { type: Type.NUMBER, description: 'Optional credit term days (default 0 for walk-in).' },
        notes: { type: Type.STRING, description: 'Optional invoice notes.' },
        items: {
          type: Type.ARRAY,
          description: 'Invoice line items.',
          items: {
            type: Type.OBJECT,
            properties: {
              productId: { type: Type.STRING, description: 'Exact product ID from search_products.' },
              productName: { type: Type.STRING, description: 'Product name for reference.' },
              quantity: { type: Type.NUMBER, description: 'Positive quantity to bill.' },
              rate: { type: Type.NUMBER, description: 'Optional override unit rate.' },
              discountPercent: { type: Type.NUMBER, description: 'Optional discount %.' },
            },
            required: ['productId', 'quantity'],
          },
        },
      },
      required: ['customerName', 'items'],
    },
  },
  propose_sales_return: {
    name: 'propose_sales_return',
    description:
      'Display a Sales Return Confirmation Card against an existing invoice (restocks tracked items when resellable). NEVER saves silently.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        invoiceId: { type: Type.STRING, description: 'Invoice ID or invoiceNo from search_invoices_and_returns.' },
        condition: { type: Type.STRING, description: 'resellable (default) or damaged.' },
        reason: { type: Type.STRING, description: 'Return reason.' },
        date: { type: Type.STRING, description: 'Optional return date YYYY-MM-DD.' },
        items: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              productId: { type: Type.STRING },
              productName: { type: Type.STRING },
              quantity: { type: Type.NUMBER },
              rate: { type: Type.NUMBER },
            },
            required: ['quantity'],
          },
        },
      },
      required: ['invoiceId', 'items'],
    },
  },
  propose_purchase_stock_in: {
    name: 'propose_purchase_stock_in',
    description:
      'Display a Supplier Purchase (Stock In) Confirmation Card increasing stock & updating costPrice. NEVER saves silently.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        supplierId: { type: Type.STRING, description: 'Exact supplier ID from search_customers(partyType="supplier").' },
        supplierName: { type: Type.STRING, description: 'Supplier name.' },
        supplierRefNo: { type: Type.STRING, description: 'Optional factory/supplier bill reference.' },
        date: { type: Type.STRING, description: 'Optional bill date YYYY-MM-DD.' },
        notes: { type: Type.STRING, description: 'Optional notes.' },
        items: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              productId: { type: Type.STRING },
              productName: { type: Type.STRING },
              quantity: { type: Type.NUMBER },
              rate: { type: Type.NUMBER, description: 'Purchase unit cost rate in PKR.' },
              discountPercent: { type: Type.NUMBER },
            },
            required: ['productId', 'quantity', 'rate'],
          },
        },
      },
      required: ['items'],
    },
  },
  propose_add_party: {
    name: 'propose_add_party',
    description:
      'Display a Confirmation Card to add a new Customer or Supplier to Accounts Ledger. NEVER saves silently.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        type: { type: Type.STRING, description: 'customer or supplier.' },
        name: { type: Type.STRING, description: 'English party/shop name.' },
        urduName: { type: Type.STRING, description: 'Optional Urdu script name.' },
        phone: { type: Type.STRING, description: 'Phone number.' },
        city: { type: Type.STRING, description: 'City.' },
        address: { type: Type.STRING, description: 'Optional address.' },
        openingBalance: { type: Type.NUMBER, description: 'Opening balance in PKR (default 0).' },
        creditTermsDays: { type: Type.NUMBER, description: 'Optional credit term days.' },
      },
      required: ['type', 'name'],
    },
  },
  propose_record_payment_or_receipt: {
    name: 'propose_record_payment_or_receipt',
    description:
      'Display a Confirmation Card to record a Receipt from a Customer or Payment to a Supplier (Cash/Bank Transfer/Cheque). NEVER saves silently.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        partyId: { type: Type.STRING, description: 'Exact party ID from search_customers.' },
        partyName: { type: Type.STRING, description: 'Fallback party name.' },
        amount: { type: Type.NUMBER, description: 'Positive PKR amount.' },
        mode: { type: Type.STRING, description: 'Cash, Bank Transfer, or Cheque.' },
        date: { type: Type.STRING, description: 'Optional date YYYY-MM-DD.' },
        reference: { type: Type.STRING, description: 'Optional bank/slip reference.' },
        notes: { type: Type.STRING, description: 'Optional notes.' },
      },
      required: ['amount', 'mode'],
    },
  },
  propose_add_shop_expense: {
    name: 'propose_add_shop_expense',
    description:
      'Display a Confirmation Card to log a daily Roznamcha shop expense. NEVER saves silently.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        category: {
          type: Type.STRING,
          description:
            'Freight / Mazdoori, Shop Rent, Electricity & Utilities, Fuel / Transport, Tea & Hospitality, Staff Salaries, Maintenance, or Miscellaneous.',
        },
        amount: { type: Type.NUMBER, description: 'Positive PKR expense amount.' },
        mode: { type: Type.STRING, description: 'Cash (default), Bank Transfer, or Cheque.' },
        description: { type: Type.STRING, description: 'Short expense description.' },
        date: { type: Type.STRING, description: 'Optional date YYYY-MM-DD.' },
      },
      required: ['amount', 'description'],
    },
  },
  propose_manage_pdc_cheque: {
    name: 'propose_manage_pdc_cheque',
    description:
      'Display a Confirmation Card to add a new PDC cheque OR mark an existing Pending cheque as cleared/bounced. NEVER saves silently.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        action: { type: Type.STRING, description: 'add, clear, or bounce.' },
        chequeId: { type: Type.STRING, description: 'Cheque ID or chequeNo (required for clear/bounce).' },
        bounceReason: { type: Type.STRING, description: 'Optional reason when bouncing.' },
        chequeNo: { type: Type.STRING, description: 'Cheque number (required for add).' },
        bankName: { type: Type.STRING, description: 'Bank name (required for add).' },
        partyId: { type: Type.STRING, description: 'Party ID (for add).' },
        partyName: { type: Type.STRING, description: 'Party name (for add).' },
        direction: { type: Type.STRING, description: 'received (default) or issued.' },
        amount: { type: Type.NUMBER, description: 'Amount in PKR (for add).' },
        issueDate: { type: Type.STRING, description: 'YYYY-MM-DD (for add).' },
        dueDate: { type: Type.STRING, description: 'Clearing date YYYY-MM-DD (for add).' },
        remarks: { type: Type.STRING, description: 'Optional remarks.' },
      },
      required: ['action'],
    },
  },
  propose_send_team_chat_message: {
    name: 'propose_send_team_chat_message',
    description:
      'Display a Confirmation Card to send an Admin coordination message to a Market/Shop/Office staff thread. NEVER sends silently.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        staffUid: { type: Type.STRING, description: 'Exact staff UID from get_team_chat_digest.' },
        staffName: { type: Type.STRING, description: 'Staff name to match thread.' },
        text: { type: Type.STRING, description: 'Message text to send.' },
        linkedInvoiceId: { type: Type.STRING, description: 'Optional invoice ID reference.' },
      },
      required: ['text'],
    },
  },
  propose_approve_staff_entry: {
    name: 'propose_approve_staff_entry',
    description:
      'Display a Confirmation Card allowing Admin to approve a pending staff entry. NEVER approves silently. Call audit_staff_entries first.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        collection: {
          type: Type.STRING,
          description: 'invoices, purchases, payments, salesReturns, expenses, cheques, parties, or products.',
        },
        recordId: { type: Type.STRING, description: 'Exact record ID or refNo of pending entry.' },
      },
      required: ['collection', 'recordId'],
    },
  },
  propose_navigate_to_item: {
    name: 'propose_navigate_to_item',
    description:
      'Show an instant 1-click button in chat to open a Pending Order Slip, Bill Photo, Party Ledger, Inventory filter, Team Chat, Field Tracking, or Invoice directly inside the app.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        targetView: {
          type: Type.STRING,
          description: 'dashboard, inventory, sales, purchases, accounts, reports, tracking, chat, billPhotos, or orderSlips.',
        },
        label: { type: Type.STRING, description: 'Short button label.' },
        description: { type: Type.STRING, description: 'Brief context line.' },
        lowStockOnly: { type: Type.BOOLEAN, description: 'When targetView=inventory, open low-stock filter.' },
        accountsTab: { type: Type.STRING, description: 'When targetView=accounts: directory, overdue, or cheques.' },
        invoiceId: { type: Type.STRING, description: 'Optional invoice ID to open directly.' },
      },
      required: ['targetView', 'label'],
    },
  },
};

export const SUB_AGENT_PROFILES = {
  inventory_agent: {
    id: 'inventory_agent',
    label: 'Inventory & Pricing',
    toolNames: [
      'search_products',
      'find_zero_price_or_cost_products',
      'get_brand_profitability',
      'get_dead_slow_stock',
      'propose_add_product',
      'propose_update_product',
      'propose_bulk_price_update',
      'propose_toggle_track_quantity',
      'propose_adjust_stock',
      'propose_navigate_to_item',
    ],
  },
  billing_purchases_agent: {
    id: 'billing_purchases_agent',
    label: 'Billing & Purchases',
    toolNames: [
      'search_products',
      'search_customers',
      'search_invoices_and_returns',
      'get_purchases_summary',
      'propose_sales_invoice',
      'propose_sales_return',
      'propose_purchase_stock_in',
      'propose_navigate_to_item',
    ],
  },
  accounts_cfo_agent: {
    id: 'accounts_cfo_agent',
    label: 'Accounts & CFO',
    toolNames: [
      'search_customers',
      'get_pnl_summary',
      'get_udhaar_aging',
      'get_pdc_cash_forecast',
      'get_daily_cash_book',
      'get_brand_profitability',
      'propose_add_party',
      'propose_record_payment_or_receipt',
      'propose_add_shop_expense',
      'propose_manage_pdc_cheque',
      'propose_navigate_to_item',
    ],
  },
  field_team_ops_agent: {
    id: 'field_team_ops_agent',
    label: 'Field & Team Ops',
    toolNames: [
      'get_field_visits_summary',
      'get_team_chat_digest',
      'get_pending_slips_and_bill_photos',
      'audit_staff_entries',
      'propose_send_team_chat_message',
      'propose_approve_staff_entry',
      'propose_navigate_to_item',
    ],
  },
};

export const ALL_ADMIN_AGENT_FUNCTION_DECLARATIONS = Object.values(TOOL_DECLS);

// Weighted keyword router supporting English, Roman Urdu, and Urdu script
const ROUTING_KEYWORDS = {
  inventory_agent: [
    'product', 'products', 'item', 'items', 'sku', 'price', 'rate', 'cost', 'zero price', 'zero-price',
    'zero cost', 'missing price', 'bulk', 'increase', 'decrease', 'barhao', 'kam karo', 'percent',
    'stock', 'qty', 'quantity', 'track', 'trackquantity', 'dead stock', 'slow stock', 'unsold',
    'blocked capital', 'brand', 'pipelar', 'sonex', 'asi', 'ifan', 'dura', 'shan', 'maal', 'godown',
    'inventory', 'catalog', 'add product', 'naya product', 'update rate', 'qeemat', 'اسٹاک', 'قیمت', 'مال',
  ],
  billing_purchases_agent: [
    'invoice', 'invoices', 'bill', 'bills', 'banao', 'sale', 'sales', 'return', 'returns',
    'wapas', 'wapsi', 'credit note', 'purchase', 'purchases', 'stock in', 'stock-in', 'khareed',
    'kharidari', 'supplier bill', 'factory', 'pdf', 'whatsapp', 'billing', 'chalan', 'parchi',
    'بل', 'انوائس', 'واپسی', 'خرید',
  ],
  accounts_cfo_agent: [
    'pnl', 'p&l', 'profit', 'loss', 'margin', 'gross', 'net', 'munafa', 'nuksan', 'cash book',
    'roznamcha', 'closing cash', 'opening cash', 'expense', 'expenses', 'kharcha', 'kharche',
    'mazdoori', 'freight', 'rent', 'kiraya', 'bijli', 'salary', 'fuel', 'chai', 'tea', 'udhaar',
    'udhar', 'receivable', 'payable', 'aging', 'overdue', 'ledger', 'khata', 'balance', 'payment',
    'receipt', 'wasooli', 'vasuli', 'jama', 'bank', 'cheque', 'check', 'pdc', 'bounced', 'cleared',
    'clear', 'party', 'customer', 'supplier', 'naya customer', 'add party', 'add supplier', 'accounts',
    'منافع', 'نقصان', 'ادھار', 'کھاتہ', 'روزنامچہ', 'خرچہ', 'چیک', 'وصولی',
  ],
  field_team_ops_agent: [
    'field', 'visit', 'visits', 'gps', 'location', 'map', 'city', 'tracking', 'track staff',
    'market staff', 'shop staff', 'office staff', 'team chat', 'chat', 'message', 'msg', 'reply',
    'bhejo', 'send message', 'order slip', 'order slips', 'slip', 'slips', 'bill photo', 'bill photos',
    'photo', 'photos', 'pending', 'approve', 'approval', 'approvals', 'audit', 'staff', 'discount flag',
    'excess discount', 'negative margin', 'manzoor', 'team', 'employee', 'usman', 'ahmed',
    'منظور', 'چیٹ', 'پرچی', 'ملازم',
  ],
};

function extractLatestUserPromptText(contents) {
  if (!Array.isArray(contents)) return '';
  for (let i = contents.length - 1; i >= 0; i -= 1) {
    const turn = contents[i];
    if (turn?.role !== 'user' || !Array.isArray(turn.parts)) continue;
    const textParts = turn.parts
      .filter((p) => p && typeof p.text === 'string' && p.text.trim().length > 0)
      .map((p) => p.text.trim());
    if (textParts.length > 0) {
      return textParts.join(' ');
    }
  }
  return '';
}

function collectCurrentTurnCalledTools(contents) {
  const called = new Set();
  if (!Array.isArray(contents)) return called;
  // Walk backwards until the latest user text message (start of current ReAct turn)
  for (let i = contents.length - 1; i >= 0; i -= 1) {
    const turn = contents[i];
    if (turn?.role === 'user' && Array.isArray(turn.parts) && turn.parts.some((p) => p?.text)) {
      break;
    }
    if (turn?.role === 'model' && Array.isArray(turn.parts)) {
      for (const part of turn.parts) {
        if (part?.functionCall?.name) {
          called.add(part.functionCall.name);
        }
      }
    }
  }
  return called;
}

/**
 * Step 0 Orchestrator Router (0ms deterministic):
 * Routes the Admin prompt to 1 or at most 2 specialist sub-agents so Gemini receives
 * a focused toolset (7–14 tools instead of 30+), keeping latency safe for Vercel 10s.
 */
export function routeAdminPromptToSubAgents(contents) {
  const text = extractLatestUserPromptText(contents).toLowerCase();
  const scores = {
    inventory_agent: 0,
    billing_purchases_agent: 0,
    accounts_cfo_agent: 0,
    field_team_ops_agent: 0,
  };

  for (const [agentId, keywords] of Object.entries(ROUTING_KEYWORDS)) {
    for (const kw of keywords) {
      if (text.includes(kw)) {
        scores[agentId] += kw.includes(' ') ? 3 : 2;
      }
    }
  }

  // Boost agents that already executed a tool during the current ReAct turn
  const calledTools = collectCurrentTurnCalledTools(contents);
  if (calledTools.size > 0) {
    for (const [agentId, profile] of Object.entries(SUB_AGENT_PROFILES)) {
      for (const tName of calledTools) {
        if (tName !== 'propose_navigate_to_item' && profile.toolNames.includes(tName)) {
          scores[agentId] += 1;
        }
      }
    }
  }

  const ranked = Object.entries(scores)
    .filter(([, score]) => score > 0)
    .sort((a, b) => b[1] - a[1]);

  if (ranked.length === 0) {
    return ['accounts_cfo_agent', 'field_team_ops_agent'];
  }

  if (ranked.length === 1) {
    return [ranked[0][0]];
  }

  // Pick 2nd agent only if it has meaningful relevance (score >= 2 or >= 40% of top)
  const [firstId, firstScore] = ranked[0];
  const [secondId, secondScore] = ranked[1];
  if (secondScore >= 2 && secondScore >= firstScore * 0.35) {
    return [firstId, secondId];
  }
  return [firstId];
}

export function getDeclarationsForSubAgents(activeSubAgents) {
  const seen = new Set();
  const out = [];
  const agents =
    Array.isArray(activeSubAgents) && activeSubAgents.length > 0
      ? activeSubAgents
      : ['accounts_cfo_agent', 'field_team_ops_agent'];

  for (const agentId of agents) {
    const profile = SUB_AGENT_PROFILES[agentId];
    if (!profile) continue;
    for (const toolName of profile.toolNames) {
      if (!seen.has(toolName) && TOOL_DECLS[toolName]) {
        seen.add(toolName);
        out.push(TOOL_DECLS[toolName]);
      }
    }
  }
  return out;
}
