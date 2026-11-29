import mongoose from 'mongoose'

// WOODISTRY PRODUCT CATEGORIES
// Legacy categories are retained for existing product compatibility.
const WOODISTRY_CATEGORIES = [
  // Current Woodistry categories
  'Kitchen',
  'Dining & Serving',
  'Storage',
  'Home Decor',
  'Gifts',

  // Previous categories retained for existing products
  'Kitchen Essentials',
  'Storage & Containers',
  'Living Room',
  'Sofas & Chairs',
  'Dining',
  'Bedroom',
  'Tables'
]

// PRODUCT SUBCATEGORIES
const PRODUCT_SUBCATEGORIES = {
  Kitchen: [
    'Spice Boxes',
    'Chopping Boards',
    'Mortar & Pestle',
    'Cooking & Serving Spoons',
    'Kitchen Organizers',
    'Cutlery Holders',
    'Utensil Holders'
  ],

  'Dining & Serving': [
    'Serving Trays',
    'Serving Platters',
    'Serving Boards',
    'Salad & Serving Bowls',
    'Cake Stands',
    'Lazy Susans',
    'Tea Coasters',
    'Cups & Mugs',
    'Napkin Holders'
  ],

  Storage: [
    'Dry Fruit Boxes',
    'Wooden Jars & Canisters',
    'Glass Jars',
    'Refreshment Jars',
    'Casseroles',
    'Fruit Baskets',
    'Storage Boxes'
  ],

  'Home Decor': [
    'Wall Shelves',
    'Keepsake Boxes',
    'Jewelry Boxes',
    'Photo Frames',
    'Wall Mirrors',
    'Wooden Figurines',
    'Wooden Carvings',
    'Wall Plaques',
    'Candle Holders'
  ],

  Gifts: [
    'Gift Sets',
    'Kitchen Gift Sets',
    'Host Gifts',
    'Spice Gift Sets',
    'Personalized Gifts'
  ],

  // Previous subcategories retained for compatibility
  'Kitchen Essentials': [
    'Spice Boxes',
    'Chopping Boards',
    'Mortar & Pestle',
    'Serving & Cooking Spoons',
    'Cutlery Holders',
    'Kitchen Organisers'
  ],

  'Storage & Containers': [
    'Dry Fruit Boxes',
    'Bowls & Jars',
    'Refreshment Jars',
    'Casseroles',
    'Folding & Fruit Baskets'
  ],

  Dining: [
    'Serving Trays',
    'Serving Platters',
    'Platters',
    'Cake Stands',
    'Tea Coasters',
    'Cups & Mugs',
    'Salad Bowls',
    'Napkin Holders'
  ]
}

// PRODUCT SIZE VARIANT SCHEMA
// Each variant represents a selectable product size with its own SKU,
// dimensions, pricing and inventory.
const productVariantSchema = new mongoose.Schema(
  {
    sizeName: {
      type: String,
      required: true,
      trim: true
    },

    sku: {
      type: String,
      required: true,
      trim: true,
      uppercase: true
    },

    dimensions: {
      width: {
        type: Number,
        required: true,
        min: 0
      },
      length: {
        type: Number,
        required: true,
        min: 0
      },
      height: {
        type: Number,
        required: true,
        min: 0
      },
      unit: {
        type: String,
        enum: ['inch', 'cm'],
        default: 'inch'
      }
    },

    mrp: {
      type: Number,
      required: true,
      min: 0
    },

    discountPercent: {
      type: Number,
      min: [0, 'Variant discount cannot be less than 0%.'],
      max: [100, 'Variant discount cannot be greater than 100%.'],
      default: 0
    },

    price: {
      type: Number,
      required: true,
      min: 0
    },

    stock: {
      type: Number,
      min: 0,
      default: 0
    },

    isActive: {
      type: Boolean,
      default: true
    }
  },
  {
    timestamps: true
  }
)

const productSchema = new mongoose.Schema(
  {
    // PRODUCT NAME
    name: {
      type: String,
      required: true,
      trim: true,
      index: true
    },

    // SEO-FRIENDLY PRODUCT URL
    slug: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
      index: true
    },

    // PRODUCT DESCRIPTION
    description: {
      type: String,
      required: true,
      trim: true
    },

    // PRODUCT DETAILS & CARE
    productDetails: {
      type: String,
      trim: true,
      default: ''
    },

    // SHIPPING & PAYMENT
    shippingPayment: {
      type: String,
      trim: true,
      default: ''
    },

    // RETURN & EXCHANGE
    returnExchange: {
      type: String,
      trim: true,
      default: ''
    },

    // PRODUCT CATEGORY
    category: {
      type: String,
      required: true,
      enum: {
        values: WOODISTRY_CATEGORIES,
        message: 'Please select a valid Woodistry product category.'
      },
      index: true,
      trim: true
    },

    // PRODUCT SUBCATEGORY
    // Optional: products can be saved with only a main category.
    subcategory: {
      type: String,
      trim: true,
      default: '',
      validate: {
        validator(value) {
          if (!value) return true

          // New Woodistry category values must use a matching subcategory.
          const validSubcategories = PRODUCT_SUBCATEGORIES[this.category]
          if (!validSubcategories) return true // Preserve legacy product data.

          return validSubcategories.includes(value)
        },
        message: 'The selected subcategory does not belong to this product category.'
      }
    },

    // HSN CODE
    // Kept as a string to preserve formatting/leading zeroes.
    // New products require an HSN code; legacy products without one can still be edited.
    hsnCode: {
      type: String,
      trim: true,
      default: '',
      required: function hsnRequiredForNewProducts() {
        return this.isNew || Boolean(this.hsnCode)
      }
    },

    // MRP / ORIGINAL PRICE (legacy and non-variant product pricing)
    mrp: {
      type: Number,
      required: true,
      min: 0
    },

    // DISCOUNT PERCENTAGE (legacy and non-variant product pricing)
    discountPercent: {
      type: Number,
      min: [0, 'Discount cannot be less than 0%.'],
      max: [100, 'Discount cannot be greater than 100%.'],
      default: 0
    },

    // SELLING PRICE (legacy and non-variant product pricing)
    // Admin calculates this from MRP and discount before sending it to the API.
    price: {
      type: Number,
      required: true,
      min: 0
    },

    // Whether the discount percentage should be displayed to customers.
    showDiscountPercent: {
      type: Boolean,
      default: false
    },

    // OLD FIELD - COMPATIBILITY
    // Keep compareAtPrice so older products/data and existing integrations continue to work.
    compareAtPrice: {
      type: Number,
      min: 0
    },

    // PRODUCT IMAGES: first image is the main product image.
    images: [
      {
        type: String,
        trim: true
      }
    ],

    // PRODUCT SIZE VARIANTS
    // Empty by default so existing products continue to work unchanged.
    variants: {
      type: [productVariantSchema],
      default: []
    },

    // AVAILABLE STOCK (legacy and non-variant product inventory)
    stock: {
      type: Number,
      min: 0,
      default: 0
    },

    // SHIPPING PACKAGE DETAILS
    // weight = KG; length, breadth, height = CM
    // These are courier package dimensions, not product dimensions.
    shipping: {
      weight: {
        type: Number,
        required: true,
        min: 0.001
      },
      length: {
        type: Number,
        required: true,
        min: 0.1
      },
      breadth: {
        type: Number,
        required: true,
        min: 0.1
      },
      height: {
        type: Number,
        required: true,
        min: 0.1
      }
    },

    // PRODUCT TAGS: featured, bestseller, new, etc.
    tags: [
      {
        type: String,
        lowercase: true,
        trim: true
      }
    ],

    // PRODUCT RATING
    rating: {
      type: Number,
      min: 0,
      max: 5,
      default: 0
    },

    // NUMBER OF REVIEWS
    reviewCount: {
      type: Number,
      min: 0,
      default: 0
    },

    // PRODUCT ACTIVE / INACTIVE
    isActive: {
      type: Boolean,
      default: true,
      index: true
    }
  },
  {
    timestamps: true
  }
)

// VALIDATE PRODUCT AND VARIANT PRICES.
productSchema.pre('validate', function validatePrices() {
  // Existing product price validation.
  if (
    this.mrp !== undefined &&
    this.price !== undefined &&
    Number(this.price) > Number(this.mrp)
  ) {
    this.invalidate('price', 'Selling price cannot be greater than MRP.')
  }

  if (
    this.discountPercent !== undefined &&
    (!Number.isFinite(Number(this.discountPercent)) ||
      Number(this.discountPercent) < 0 ||
      Number(this.discountPercent) > 100)
  ) {
    this.invalidate('discountPercent', 'Discount must be between 0 and 100%.')
  }

  // Variant SKU uniqueness within this product.
  // SKU uniqueness across different products should also be enforced in the API/database.
  const variantSkus = new Set()

  this.variants.forEach((variant, index) => {
    const sku = String(variant.sku || '').trim().toUpperCase()

    if (sku && variantSkus.has(sku)) {
      this.invalidate(
        `variants.${index}.sku`,
        'Each size variant must have a unique SKU within this product.'
      )
    }

    if (sku) variantSkus.add(sku)

    if (
      variant.mrp !== undefined &&
      variant.price !== undefined &&
      Number(variant.price) > Number(variant.mrp)
    ) {
      this.invalidate(
        `variants.${index}.price`,
        'Variant selling price cannot be greater than variant MRP.'
      )
    }

    if (
      variant.discountPercent !== undefined &&
      (!Number.isFinite(Number(variant.discountPercent)) ||
        Number(variant.discountPercent) < 0 ||
        Number(variant.discountPercent) > 100)
    ) {
      this.invalidate(
        `variants.${index}.discountPercent`,
        'Variant discount must be between 0 and 100%.'
      )
    }
  })
})

// TEXT SEARCH INDEX
productSchema.index({
  name: 'text',
  description: 'text',
  productDetails: 'text',
  tags: 'text'
})

// PRODUCT INDEXES
productSchema.index({
  category: 1,
  subcategory: 1,
  isActive: 1
})

productSchema.index({ createdAt: -1 })

export default mongoose.model('Product', productSchema)
