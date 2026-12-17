import mongoose from 'mongoose'

const { Schema } = mongoose
const optionalNumber = { type: Number, default: null }
const percent = { ...optionalNumber, min: 0, max: 100 }
const requiredText = { type: String, required: true, trim: true }
const embedded = fields => new Schema(fields, { _id: false })

const weather = embedded({
  temp: { type: Number, required: true },
  feelsLike: optionalNumber,
  relativeHumidity: percent,
  windSpeed: optionalNumber,
  windGust: optionalNumber,
  uvIndex: optionalNumber,
  precipitation: percent,
  precipitationMm: optionalNumber,
  conditionText: requiredText,
  iconBaseUri: { type: String, default: null },
  observedAt: { type: Date, default: null },
})

const airQuality = embedded({
  aqi: { type: Number, min: 0, max: 100, required: true },
  category: requiredText,
  dominantPollutant: { type: String, default: null },
})
const pollen = embedded({ grass: optionalNumber, tree: optionalNumber, weed: optionalNumber })
const alert = embedded({
  severity: { ...requiredText, enum: ['high', 'medium', 'low'] },
  title: { ...requiredText, maxlength: 72 },
  action: { ...requiredText, maxlength: 200 },
})

const schema = new Schema({
  key: { ...requiredText, unique: true },
  aliases: { type: [String], index: true, select: false },
  lat: { type: Number, required: true, min: -90, max: 90 },
  lng: { type: Number, required: true, min: -180, max: 180 },
  locationName: requiredText,
  weather: { type: weather, required: true },
  airQuality: { type: airQuality, default: null },
  pollen: { type: pollen, default: null },
  alerts: { type: [alert], required: true, validate: list => list.length > 0 && list.length <= 4 },
  alertSource: { ...requiredText, enum: ['gemini', 'fallback'] },
  fetchedAt: { type: Date, required: true },
  expiresAt: { type: Date, required: true },
}, { collection: 'weather_cache', versionKey: false })

// Store an absolute deadline so changing the TTL requires no index migration.
schema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 })

export default mongoose.model('WeatherCache', schema)
