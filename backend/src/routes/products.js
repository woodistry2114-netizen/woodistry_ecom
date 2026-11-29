import { Router } from 'express'

import Product from '../models/Product.js'

import Review from '../models/Reviews.js'

import Subscriber from '../models/Subscriber.js'

import { sendEmail } from '../services/integrations.js'

import {

  asyncHandler,

  adminOnly,

  protect,

  productSchema,

  validate

} from '../middleware/index.js'

const router = Router()

// Current categories used by the Woodistry storefront and admin form.

// Current Woodistry categories used by the storefront and admin form.

const PRODUCT_SUBCATEGORIES = Object.freeze({

  Kitchen: Object.freeze([

    'Spice Boxes',

    'Chopping Boards',

    'Mortar & Pestle',

    'Cooking & Serving Spoons',

    'Kitchen Organizers',

    'Cutlery Holders',

    'Utensil Holders'

  ]),

  'Dining & Serving': Object.freeze([

    'Serving Trays',

    'Serving Platters',

    'Serving Boards',

    'Salad & Serving Bowls',

    'Cake Stands',

    'Lazy Susans',

    'Tea Coasters',

    'Cups & Mugs',

    'Napkin Holders'

  ]),

  Storage: Object.freeze([

    'Dry Fruit Boxes',

    'Wooden Jars & Canisters',

    'Glass Jars',

    'Refreshment Jars',

    'Casseroles',

    'Fruit Baskets',

    'Storage Boxes'

  ]),

  'Home Decor': Object.freeze([

    'Wall Shelves',

    'Keepsake Boxes',

    'Jewelry Boxes',

    'Photo Frames',

    'Wall Mirrors',

    'Wooden Figurines',

    'Wooden Carvings',

    'Wall Plaques',

    'Candle Holders'

  ]),

  Gifts: Object.freeze([

    'Gift Sets',

    'Kitchen Gift Sets',

    'Host Gifts',

    'Spice Gift Sets',

    'Personalized Gifts'

  ])

})

const WOODISTRY_CATEGORIES = Object.freeze(

  Object.keys(PRODUCT_SUBCATEGORIES)

)

// Legacy category values remain accepted for existing products.

// They are not returned by the current categories endpoint.

const LEGACY_WOODISTRY_CATEGORIES = Object.freeze([

  'Kitchen Essentials',

  'Storage & Containers',

  'Living Room',

  'Sofas & Chairs',

  'Dining',

  'Bedroom',

  'Tables'

])

const ALL_ALLOWED_CATEGORIES = new Set([

  ...WOODISTRY_CATEGORIES,

  ...LEGACY_WOODISTRY_CATEGORIES

])

const roundMoney = value => Math.round((Number(value) + Number.EPSILON) * 100) / 100


// ============================================================
// PRODUCT SIZE VARIANT HELPERS
// ============================================================

const normalizeAndValidateVariants = async (variants, currentProductId = null) => {
  if (!Array.isArray(variants)) {
    return {
      error: 'Variants must be provided as an array.'
    }
  }

  if (variants.length === 0) return { variants: [] }

  const normalized = []
  const seenSkus = new Set()

  for (let index = 0; index < variants.length; index += 1) {
    const item = variants[index] || {}
    const sizeName = String(item.sizeName || '').trim()
    const sku = String(item.sku || '').trim().toUpperCase()
    const mrp = Number(item.mrp)
    const discountPercent = Number(item.discountPercent ?? 0)
    const submittedPrice = item.price === undefined || item.price === ''
      ? NaN
      : Number(item.price)
    const stock = Number(item.stock ?? 0)
    const dimensions = item.dimensions || {}
    const width = Number(dimensions.width)
    const length = Number(dimensions.length)
    const height = Number(dimensions.height)
    const unit = String(dimensions.unit || 'inch').toLowerCase()

    if (!sizeName || !sku) {
      return { error: `Variant ${index + 1}: size name and SKU are required.` }
    }

    if (seenSkus.has(sku)) {
      return { error: `Duplicate SKU "${sku}" found in the submitted variants.` }
    }
    seenSkus.add(sku)

    if (!Number.isFinite(mrp) || mrp < 0) {
      return { error: `Variant ${index + 1}: enter a valid MRP.` }
    }

    if (!Number.isFinite(discountPercent) || discountPercent < 0 || discountPercent > 100) {
      return { error: `Variant ${index + 1}: discount must be between 0 and 100%.` }
    }

    const price = Number.isFinite(submittedPrice)
      ? roundMoney(submittedPrice)
      : roundMoney(mrp * (1 - discountPercent / 100))

    if (price < 0 || price > mrp) {
      return { error: `Variant ${index + 1}: selling price cannot be higher than MRP.` }
    }

    if (!Number.isInteger(stock) || stock < 0) {
      return { error: `Variant ${index + 1}: stock must be a whole number of 0 or more.` }
    }

    if (
      !Number.isFinite(width) || width <= 0 ||
      !Number.isFinite(length) || length <= 0 ||
      !Number.isFinite(height) || height <= 0
    ) {
      return { error: `Variant ${index + 1}: width, length and height must be greater than 0.` }
    }

    if (!['inch', 'cm'].includes(unit)) {
      return { error: `Variant ${index + 1}: dimensions unit must be inch or cm.` }
    }

    normalized.push({
      sizeName,
      sku,
      dimensions: { width, length, height, unit },
      mrp,
      discountPercent,
      price,
      stock,
      isActive: item.isActive !== false
    })
  }

  const skus = normalized.map(variant => variant.sku)
  const skuQuery = { 'variants.sku': { $in: skus } }

  if (currentProductId) {
    skuQuery._id = { $ne: currentProductId }
  }

  const existingSkuProduct = await Product.findOne(skuQuery).select('name variants.sku').lean()

  if (existingSkuProduct) {
    const conflictingSku = existingSkuProduct.variants?.find(variant =>
      skus.includes(String(variant.sku || '').toUpperCase())
    )?.sku

    return {
      error: `SKU "${conflictingSku || ''}" is already used by another product.`
    }
  }

  return { variants: normalized }
}

const syncLegacyPricingFromFirstVariant = (productData, variants) => {
  if (!Array.isArray(variants) || variants.length === 0) return productData

  // Keep legacy fields in sync so existing product cards, sorting and integrations
  // continue to work until the storefront is updated to read selected variants.
  const firstActiveVariant = variants.find(variant => variant.isActive) || variants[0]

  productData.mrp = firstActiveVariant.mrp
  productData.discountPercent = firstActiveVariant.discountPercent
  productData.price = firstActiveVariant.price
  productData.stock = variants.reduce((total, variant) => total + Number(variant.stock || 0), 0)
  productData.compareAtPrice = firstActiveVariant.mrp

  return productData
}

// ============================================================

// NEWSLETTER PRODUCT ANNOUNCEMENT

// ============================================================

const sendNewProductAnnouncement = async product => {

  try {

    const subscribers = await Subscriber.find({

      isSubscribed: true

    })

      .select('email -_id')

      .lean()

    if (!subscribers.length) {

      console.log(

        '[Newsletter] No active subscribers found.'

      )

      return

    }

    const productImage =

      Array.isArray(product.images) &&

      product.images.length > 0

        ? product.images[0]

        : ''

    const clientUrl = (

      process.env.CLIENT_URL ||

      process.env.FRONTEND_URL ||

      ''

   ).replace(/\/+$/, '')

    const productUrl = clientUrl

      ? `${clientUrl}/product/${encodeURIComponent(

          product.slug || product._id

        )}`

      : '#'

    const productName =

      String(product.name || 'A new piece').trim()

    const productPrice = Number(product.price)

    const formattedProductPrice =

      Number.isFinite(productPrice)

        ? new Intl.NumberFormat('en-US', {

            style: 'currency',

            currency: 'USD'

          }).format(productPrice)

        : ''

    const imageHtml = productImage

      ? `

        <img

          src="${productImage}"

          alt="${productName}"

          style="

            display:block;

            width:100%;

            height:360px;

            object-fit:cover;

          "

        />

      `

      : ''

    const priceHtml =

      Number.isFinite(productPrice)

        ? `

          <p

            style="

              margin:24px 0;

              font-family:Georgia,'Times New Roman',serif;

              font-size:22px;

              color:#292824;

            "

          >

            ${formattedProductPrice}

          </p>

        `

        : ''

    const emailHtml = `

      <div

        style="

          margin:0;

          padding:40px 20px;

          background:#f6f2eb;

          font-family:Arial,Helvetica,sans-serif;

          color:#292824;

        "

      >

        <div

          style="

            max-width:600px;

            margin:0 auto;

            background:#ffffff;

            border:1px solid #e8e1d7;

            border-radius:20px;

            overflow:hidden;

          "

        >

          ${imageHtml}

          <div

            style="

              padding:42px 34px;

              text-align:center;

            "

          >

            <div

              style="

                font-size:11px;

                letter-spacing:4px;

                text-transform:uppercase;

                color:#b84d32;

                font-weight:600;

              "

            >

              Just arrived at WOODISTRY

            </div>

            <h1

              style="

                margin:16px 0 14px;

                font-family:Georgia,'Times New Roman',serif;

                font-size:34px;

                line-height:1.2;

                font-weight:400;

                color:#292824;

              "

            >

              ${productName}

            </h1>

            <p

              style="

                margin:0 auto;

                max-width:470px;

                font-size:15px;

                line-height:1.8;

                color:#706d67;

              "

            >

              A new piece has found its way into the

              WOODISTRY collection — thoughtfully selected to

              bring warmth, character, and lasting comfort

              to your space.

            </p>

            ${priceHtml}

            <a

              href="${productUrl}"

              style="

                display:inline-block;

                padding:14px 24px;

                background:#292824;

                color:#ffffff;

                text-decoration:none;

                border-radius:999px;

                font-size:13px;

                letter-spacing:.5px;

              "

            >

              Discover the piece

            </a>

            <div

              style="

                margin:32px auto;

                width:70px;

                height:1px;

                background:#d8d0c5;

              "

            ></div>

            <p

              style="

                margin:0;

                font-family:Georgia,'Times New Roman',serif;

                font-size:18px;

                color:#292824;

              "

            >

              With warmth,<br />

              <span style="font-size:16px;">

                Team WOODISTRY

              </span>

            </p>

          </div>

          <div

            style="

              padding:20px 30px;

              text-align:center;

              background:#f8f5ef;

              border-top:1px solid #eee8df;

              font-size:12px;

              line-height:1.6;

              color:#8a857d;

            "

          >

            You’re receiving this because you subscribed

            to WOODISTRY updates.

          </div>

        </div>

      </div>

    `

    const results = await Promise.allSettled(

      subscribers.map(({ email }) =>

        sendEmail({

          to: email,

          subject: `New at WOODISTRY — ${productName}`,

          html: emailHtml

        })

      )

    )

    const failed = results.filter(

      result => result.status === 'rejected'

    ).length

    const successful =

      subscribers.length - failed

    if (failed > 0) {

      console.error(

        `[Newsletter] ${failed} product announcement email(s) failed.`

      )

    }

    console.log(

      `[Newsletter] Product announcement sent to ${successful}/${subscribers.length} subscriber(s).`

    )

  } catch (error) {

    console.error(

      '[Newsletter] Product announcement error:',

      error

    )

  }

}

// ============================================================

// GET ALL PRODUCTS

// GET /api/products

// ============================================================

router.get(

  '/',

  asyncHandler(async (req, res) => {

    const {

      search,

      category,

      subcategory,

      minPrice,

      maxPrice,

      inStock,

      tag,

      sort = 'newest'

    } = req.query

    const page = Math.max(

      1,

      Number(req.query.page) || 1

    )

    const limit = Math.min(

      48,

      Math.max(

        1,

        Number(req.query.limit) || 24

      )

    )

    const filter = {

      isActive: true

    }

    // Category filter

    if (category) {

      filter.category = String(category).trim()

    }

    // Subcategory filter. This is combined with category when both are sent.

    if (subcategory) {

      filter.subcategory = String(subcategory).trim()

    }

    // Search

    if (search) {

      filter.$text = {

        $search: String(search).trim()

      }

    }

    // Price filters

    const min = Number(minPrice)

    const max = Number(maxPrice)

    if (

      minPrice !== undefined &&

      Number.isFinite(min)

    ) {

      filter.price = {
        ...(filter.price || {}),
        $gte: Math.max(0, min)
      }

    }

    if (

      maxPrice !== undefined &&

      Number.isFinite(max)

    ) {

      filter.price = {

        ...(filter.price || {}),

        $lte: Math.max(0, max)

      }

    }

    // Stock filter

    if (inStock === 'true') {

      filter.stock = {

        $gt: 0

      }

    }

    // Tag filter

    if (tag) {

      filter.tags = String(tag)

        .trim()

        .toLowerCase()

    }

    // Sorting

    const sortMap = {

      newest: {

        createdAt: -1

      },

      price_low: {

        price: 1

      },

      price_high: {

        price: -1

      },

      rating: {

        rating: -1,

        createdAt: -1

      }

    }

    const skip = (page - 1) * limit

    const [products, total] = await Promise.all([

      Product

        .find(filter)

        .sort(sortMap[sort] || sortMap.newest)

        .skip(skip)

        .limit(limit)

        .lean(),

      Product.countDocuments(filter)

    ])

    // Live review stats

    const productIds = products.map(

      product => product._id

    )

    let reviewStats = []

    if (productIds.length > 0) {

      reviewStats = await Review.aggregate([

        {

          $match: {

            product: {

              $in: productIds

            },

            $or: [

              {

                isActive: true

              },

              {

                isActive: {

                  $exists: false

                }

              }

            ]

          }

        },

        {

          $group: {

            _id: '$product',

            rating: {

              $avg: '$rating'

            },

            reviewCount: {

              $sum: 1

            }

          }

        }

      ])

    }

    const reviewStatsMap = new Map(

      reviewStats.map(stat => [

        String(stat._id),

        {

          rating: Number(

            Number(stat.rating || 0).toFixed(2)

          ),

          reviewCount: Number(

            stat.reviewCount || 0

          )

        }

      ])

    )

    const productsWithReviews = products.map(

      product => {

        const stats = reviewStatsMap.get(

          String(product._id)

        )

        return {

          ...product,

          rating: stats

            ? stats.rating

            : Number(product.rating || 0),

          reviewCount: stats

            ? stats.reviewCount

            : Number(product.reviewCount || 0)

        }

      }

    )

    return res.json({

      success: true,

      data: productsWithReviews,

      pagination: {

        page,

        limit,

        total,

        pages: Math.ceil(total / limit)

      }

    })

  })

)

// ============================================================

// GET WOODISTRY CATEGORIES

// GET /api/products/categories

// Must be before '/:identifier'.

// ============================================================

router.get(

  '/categories',

  (req, res) => {

    return res.json({

      success: true,

      data: WOODISTRY_CATEGORIES,

      categories: WOODISTRY_CATEGORIES,

      subcategories: PRODUCT_SUBCATEGORIES

    })

  }

)

// ============================================================

// GET SINGLE PRODUCT

// GET /api/products/:identifier

// Supports slug and MongoDB ID

// ============================================================

router.get(

  '/:identifier',

  asyncHandler(async (req, res) => {

    const identifier =

      String(req.params.identifier).trim()

    let product = await Product.findOne({

      slug: identifier.toLowerCase(),

      isActive: true

    }).lean()

    if (

      !product &&

      /^[a-fA-F0-9]{24}$/.test(identifier)

    ) {

      product = await Product.findOne({

        _id: identifier,

        isActive: true

      }).lean()

    }

    if (!product) {

      return res.status(404).json({

        success: false,

        message: 'Product not found'

      })

    }

    const reviewStats = await Review.aggregate([

      {

        $match: {

          product: product._id,

          $or: [

            {

              isActive: true

            },

            {

              isActive: {

                $exists: false

              }

            }

          ]

        }

      },

      {

        $group: {

          _id: '$product',

          rating: {

            $avg: '$rating'

          },

          reviewCount: {

            $sum: 1

          }

        }

      }

    ])

    const stats = reviewStats[0]

    const rating = stats

      ? Number(

          Number(stats.rating || 0).toFixed(2)

        )

      : Number(product.rating || 0)

    const reviewCount = stats

      ? Number(stats.reviewCount || 0)

      : Number(product.reviewCount || 0)

    product.rating = rating

    product.reviewCount = reviewCount

    return res.json({

      success: true,

      data: product

    })

  })

)

// ============================================================

// CREATE PRODUCT

// POST /api/products

// ============================================================

router.post(

  '/',

  protect,

  adminOnly,

  validate(productSchema),

  asyncHandler(async (req, res) => {

    const productData = {
      ...req.validated.body,
      // Preserve variants even if the existing product validation schema
      // does not yet include this field.
      ...(req.body.variants !== undefined ? { variants: req.body.variants } : {})
    }

    if (productData.variants !== undefined) {
      const variantResult = await normalizeAndValidateVariants(productData.variants)
      if (variantResult.error) {
        return res.status(422).json({ success: false, message: variantResult.error })
      }
      productData.variants = variantResult.variants
      syncLegacyPricingFromFirstVariant(productData, productData.variants)
    }

    const mrp = Number(productData.mrp)

    const submittedPrice = Number(productData.price)

    if (!Number.isFinite(mrp) || mrp < 0 || !Number.isFinite(submittedPrice) || submittedPrice < 0) {

      return res.status(422).json({

        success: false,

        message: 'MRP and selling price must be valid non-negative amounts'

      })

    }

    if (productData.discountPercent !== undefined) {

      const discountPercent = Number(productData.discountPercent)

      if (!Number.isFinite(discountPercent) || discountPercent < 0 || discountPercent > 100) {

        return res.status(422).json({

          success: false,

          message: 'Discount must be between 0 and 100%'

        })

      }

      productData.discountPercent = discountPercent

      productData.price = roundMoney(mrp * (1 - discountPercent / 100))

    } else {

      // Older clients may send only MRP and selling price.

      productData.discountPercent = mrp > 0

        ? roundMoney(((mrp - submittedPrice) / mrp) * 100)

        : 0

      productData.price = submittedPrice

    }

    if (productData.price > mrp) {

      return res.status(422).json({

        success: false,

        message: 'Selling price cannot be higher than MRP'

      })

    }

    productData.showDiscountPercent = productData.showDiscountPercent === true

    productData.compareAtPrice = productData.mrp

    if (Array.isArray(productData.images)) {

      productData.images =

        productData.images

          .map(image => String(image).trim())

          .filter(Boolean)

    } else {

      productData.images = []

    }

    const product =

      await Product.create(productData)

    await sendNewProductAnnouncement(product)

    return res.status(201).json({

      success: true,

      message: 'Product created successfully',

      data: product

    })

  })

)

// ============================================================

// UPDATE PRODUCT

// PATCH /api/products/:id

// ============================================================

router.patch(

  '/:id',

  protect,

  adminOnly,

  asyncHandler(async (req, res) => {

    if (

      !/^[a-fA-F0-9]{24}$/.test(

        req.params.id

      )

    ) {

      return res.status(400).json({

        success: false,

        message: 'Invalid product ID'

      })

    }

    const product =

      await Product.findById(

        req.params.id

      )

    if (!product) {

      return res.status(404).json({

        success: false,

        message: 'Product not found'

      })

    }

    const updateData = {
      ...req.body
    }

    if (updateData.variants !== undefined) {
      const variantResult = await normalizeAndValidateVariants(
        updateData.variants,
        product._id
      )
      if (variantResult.error) {
        return res.status(422).json({ success: false, message: variantResult.error })
      }
      updateData.variants = variantResult.variants
      syncLegacyPricingFromFirstVariant(updateData, updateData.variants)
    }

    delete updateData._id

    delete updateData.createdAt

    delete updateData.updatedAt

    // Category and subcategory must match the Woodistry catalogue.

    if (updateData.category !== undefined) {

      updateData.category = String(updateData.category).trim()

      if (!ALL_ALLOWED_CATEGORIES.has(updateData.category)) {

        return res.status(422).json({

          success: false,

          message: 'Please select a valid Woodistry product category'

        })

      }

    }

    const categoryFieldsChanged =

      updateData.category !== undefined || updateData.subcategory !== undefined

    const finalCategory = updateData.category ?? product.category

    if (updateData.subcategory !== undefined) {

      updateData.subcategory = String(updateData.subcategory).trim()

    }

    const finalSubcategory = updateData.subcategory ?? product.subcategory ?? ''

    const allowedSubcategories = PRODUCT_SUBCATEGORIES[finalCategory]

    if (

      categoryFieldsChanged &&

      finalSubcategory &&

      allowedSubcategories &&

      !allowedSubcategories.includes(finalSubcategory)

    ) {

      return res.status(422).json({

        success: false,

        message: 'Please select a subcategory that belongs to the selected category'

      })

    }

    // HSN is kept as a string so leading zeroes are not lost.

    if (updateData.hsnCode !== undefined) {

      updateData.hsnCode = String(updateData.hsnCode).trim()

      if (!updateData.hsnCode || updateData.hsnCode.length > 20) {

        return res.status(422).json({

          success: false,

          message: 'HSN code is required and must not exceed 20 characters'

        })

      }

    }

    // Validate customer-facing discount visibility.

    if (updateData.showDiscountPercent !== undefined && typeof updateData.showDiscountPercent !== 'boolean') {

      return res.status(422).json({

        success: false,

        message: 'showDiscountPercent must be true or false'

      })

    }

    // MRP

    if (updateData.mrp !== undefined) {

      updateData.mrp =

        Number(updateData.mrp)

      if (

        !Number.isFinite(updateData.mrp) ||

        updateData.mrp < 0

      ) {

        return res.status(422).json({

          success: false,

          message: 'Invalid MRP'

        })

      }

      updateData.compareAtPrice =

        updateData.mrp

    }

    // Discount percentage and authoritative selling-price calculation.

    if (updateData.discountPercent !== undefined) {

      updateData.discountPercent = Number(updateData.discountPercent)

      if (

        !Number.isFinite(updateData.discountPercent) ||

        updateData.discountPercent < 0 ||

        updateData.discountPercent > 100

      ) {

        return res.status(422).json({

          success: false,

          message: 'Discount must be between 0 and 100%'

        })

      }

      const mrpForDiscount = updateData.mrp !== undefined

        ? updateData.mrp

        : Number(product.mrp)

      updateData.price = roundMoney(

        mrpForDiscount * (1 - updateData.discountPercent / 100)

      )

    }

    // Selling price

    if (updateData.price !== undefined) {

      updateData.price =

        Number(updateData.price)

      if (

        !Number.isFinite(updateData.price) ||

        updateData.price < 0

      ) {

        return res.status(422).json({

          success: false,

          message: 'Invalid selling price'

        })

      }

    }

    // Price relationship

    const finalMrp =

      updateData.mrp !== undefined

        ? updateData.mrp

        : product.mrp

    const finalPrice =

      updateData.price !== undefined

        ? updateData.price

        : product.price

    if (finalPrice > finalMrp) {

      return res.status(422).json({

        success: false,

        message:

          'Selling price cannot be higher than MRP'

      })

    }

    // Stock

    if (updateData.stock !== undefined) {

      updateData.stock =

        Number(updateData.stock)

      if (

        !Number.isInteger(updateData.stock) ||

        updateData.stock < 0

      ) {

        return res.status(422).json({

          success: false,

          message:

            'Stock must be a valid whole number'

        })

      }

    }

    // Images

    if (updateData.images !== undefined) {

      if (!Array.isArray(updateData.images)) {

        return res.status(422).json({

          success: false,

          message: 'Images must be an array'

        })

      }

      updateData.images =

        updateData.images

          .map(image => String(image).trim())

          .filter(Boolean)

    }

    Object.assign(product, updateData)

    await product.save()

    return res.json({

      success: true,

      message: 'Product updated successfully',

      data: product

    })

  })

)

// ============================================================

// DELETE / ARCHIVE PRODUCT

// DELETE /api/products/:id

// ============================================================

router.delete(

  '/:id',

  protect,

  adminOnly,

  asyncHandler(async (req, res) => {

    if (

      !/^[a-fA-F0-9]{24}$/.test(

        req.params.id

      )

    ) {

      return res.status(400).json({

        success: false,

        message: 'Invalid product ID'

      })

    }

    const product =

      await Product.findByIdAndUpdate(

        req.params.id,

        {

          isActive: false

        },

        {

          new: true

        }

      )

    if (!product) {

      return res.status(404).json({

        success: false,

        message: 'Product not found'

      })

    }

    return res.json({

      success: true,

      message: 'Product archived'

    })

  })

)

// ============================================================

// EXPORT

// ============================================================

export default router
