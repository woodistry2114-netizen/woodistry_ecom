import mongoose from 'mongoose'
import { env } from './env.js'

export async function connectDatabase() {
  if (!env.mongoUri) {
    console.warn(
      '[Woodistry] MONGODB_URI is not configured; API will start without a database connection.'
    )
    return null
  }

  mongoose.set('strictQuery', true)

  try {
    await mongoose.connect(env.mongoUri, {
      serverSelectionTimeoutMS: 5000
    })

    console.log('[Woodistry] MongoDB connected')

    return mongoose.connection
  } catch (error) {
    console.error('[Woodistry] MongoDB connection failed:', error.message)
    throw error
  }
}

export async function disconnectDatabase() {
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect()
    console.log('[Woodistry] MongoDB disconnected')
  }
}