import { schemeCategories } from '../../config/schemeSources.js'

const [machinery, water, crops, services] = schemeCategories

// Match by project subject, never by the department's changeable row number.
// Programme targets are plans. Do not promise approval, dates or individual grants.
const topics = [
  [/inclusive agriculture transformation|\bpriat\b/i, water, 'Solar irrigation and watercourses',
    'The project helps farms save water and use solar power for irrigation.',
    'Repair and line water channels', 'Install water-saving irrigation systems', 'Use solar power to run irrigation'],
  [/(?:agricultural )?farm mechani[sz]ation project/i, machinery, 'Farm machinery subsidy',
    'Punjab helps farmers pay for selected farm tools.',
    'Choose from two groups of tools'],
  [/punjab clean air/i, machinery, 'Super Seeder subsidy',
    'Punjab helps farmers buy Super Seeders to sow crops without burning stubble.',
    'Sow directly into crop residue', 'Reduce smoke from burning stubble'],
  [/agricultural research in punjab/i, crops, 'Farm research in Faisalabad',
    'A research centre in Faisalabad will test new farming methods.',
    'Research into local farming problems', 'New farming methods tested before wider use'],
  [/modernizing agriculture extension services/i, services, 'Local Kissan Centres',
    'New Kissan Centres bring farming advice closer to farmers.',
    'Meet agricultural advisers closer to home', 'Get help with farming questions'],
  [/cotton in bahawalpur/i, machinery, 'Cotton farming in Bahawalpur',
    'Cotton growers in Bahawalpur can get training and help buying equipment.',
    'Support for sprayers and chisel ploughs', 'Training to improve cotton yields'],
  [/revival of citrus/i, crops, 'Better citrus plants',
    'The project supports healthier citrus nurseries and practical training for growers.',
    'Certified citrus plants', 'Hands-on training at farmer field schools', 'Field demonstrations of growing methods'],
  [/indus basin/i, water, 'Water planning for farms',
    'Farmers learn to manage water as rainfall and temperatures change.',
    'Plan watering around crop needs', 'Learn farming methods for changing weather'],
  [/mobile laborator.*soil/i, services, 'Soil and water testing',
    'Mobile labs bring soil and water testing to farms in selected districts.',
    'Get soil and water tested on site', 'Get advice on nutrients your crops need'],
  [/horticulture research.*pattoki/i, crops, 'Nursery support in Pattoki',
    'A new centre will help local nurseries grow plants in Pattoki.',
    'Local access to plant specialists', 'Practical help for nursery growers'],
  [/pest surveillance/i, services, 'Crop pest checks',
    'Field teams check crops for pests across Punjab.',
    'Help spotting pest problems early', 'Local plant protection support'],
  [/productivity enhancement in mango/i, crops, 'Healthy mango plants',
    'The project supports healthy mango plants and research into new varieties.',
    'Certified disease-free mango plants', 'Grafting material for registered nurseries'],
  [/date\s*palm in south punjab/i, crops, 'Date palms in South Punjab',
    'Growers can work together to improve date palm farming in South Punjab.',
    'Connect with other date growers', 'Research into local growing problems', 'Trials of new date varieties'],
  [/crop reporting/i, services, 'Crop estimates by tehsil',
    'A website and mobile app will provide local crop estimates.',
    'Check crop estimates for your area', 'Use local estimates to plan planting'],
  [/agriculture house/i, services, 'Farmer meetings in Lahore',
    'Agriculture House in Lahore is improving its space for farmer meetings.',
    'Improved hall for farmer activities', 'Space to discuss farming needs with officials'],
  [/agricultural information/i, services, 'Digital farming information',
    'The department will share farming information through digital channels.',
    'Access farming updates remotely', 'Learn from digital farming programmes'],
  [/biological control.*attock/i, crops, 'Helpful insects for crops',
    'A lab in Attock will raise insects that help control crop pests.',
    'Access beneficial insects for your fields', 'Control pests with natural predators'],
]

const shorten = (text, n) => text.trim().split(/\s+/u).slice(0, n).join(' ').replace(/[.,;:]+$/, '')

function classify(text) {
  if (/irrigat|watercourse|canal|water management/i.test(text)) return water
  if (/machin|subsid|tractor|seeder|implement/i.test(text)) return machinery
  if (/crop|seed|research|horticultur|nurser/i.test(text)) return crops
  return services
}

export function simplify(title, targets, gestationPeriod) {
  const period = gestationPeriod || title.match(/\((\d{4}\s*(?:to|[-–])\s*\d{2,4})\)/i)?.[1]
  const years = period?.match(/^(\d{4})(?:-\d{2} to \d{4}-|\s*(?:to|[-–])\s*)(\d{2,4})$/i)
  const end = years && (years[2].length === 2 ? years[1].slice(0, 2) + years[2] : years[2])
  const timeline = years ? years[1] + '–' + end : null
  const text = targets.join(' ')
  const percent = text.match(/(\d{1,3})\s*%\s*subsid|subsid\w*\s*\(?(\d{1,3})\s*%/i)?.slice(1).find(Boolean)
  const topic = topics.find(([pattern]) => pattern.test(title))
  if (topic) {
    const [, category, simpleTitle, scope, ...benefits] = topic
    if (category === machinery && percent && +percent <= 100) {
      benefits.unshift(percent + '% subsidy on eligible equipment')
    }
    if (benefits.length < 2) benefits.push('Help with the cost of farm equipment')
    return { simpleTitle, scope, farmerBenefits: benefits.slice(0, 3), timeline, category }
  }

  // Conservative fallback for newly published projects pending a reviewed topic.
  const simplifyText = value => value.replace(/\bADP\b|\(\s*\d{4}[^)]*\)/gi, '').replace(/^[\s:–-]+/, '').trim()
    .replace(/^(?:(?:establishment|provision|promotion|development|revamping|strengthening) of\s+)+/i, '')
  const simpleTitle = shorten(simplifyText(title) || 'Punjab farm support', 8)
  const plain = targets.flatMap(t => t.split(/[;•]/)).map(t => t.replace(/\([^)]*(?:Rs\.?|million)[^)]*\)/gi, ''))
    .filter(t => !/procure|allocation|million|\bRs\b|recruitment|administrative|staff|department|budget|hiring/i.test(t))
    .map(simplifyText).filter(Boolean)
  const farmerBenefits = [...new Set(plain.map(t => shorten(t, 11)).filter(Boolean))].slice(0, 3)
  if (!farmerBenefits.length) farmerBenefits.push('Check the official notice for available support')
  if (farmerBenefits.length === 1) farmerBenefits.push('Ask your local agriculture office about eligibility')
  return {
    simpleTitle, timeline, farmerBenefits,
    scope: 'This scheme covers ' + simpleTitle + '.',
    category: classify(title + ' ' + text),
  }
}
