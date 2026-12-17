// Place names only. The submitted description uses the ordinary weather geocoder.
const regions = {
  'Islamabad Capital Territory': ['Islamabad', 'Tarnol', 'Bhara Kahu'],
  Punjab: [
    'Lahore', 'Multan', 'Faisalabad', 'Rawalpindi', 'Bahawalpur', 'Sargodha', 'Sialkot',
    'Gujranwala', 'Rahim Yar Khan', 'Okara', 'Sahiwal', 'Vehari', 'Jhang', 'Dera Ghazi Khan',
    'Multan Saddar', 'Muzaffargarh', 'Muridke', 'Murree', 'Mailsi',
    'Burewala', 'Khanewal', 'Kabirwala', 'Mian Channu', 'Shujabad', 'Jalalpur Pirwala',
    'Lodhran', 'Dunyapur', 'Kahror Pakka', 'Bahawalnagar', 'Chishtian', 'Hasilpur',
    'Chakwal', 'Attock', 'Gujrat', 'Kasur', 'Chunian', 'Pattoki', 'Sheikhupura', 'Nankana Sahib',
    'Narowal', 'Hafizabad', 'Mandi Bahauddin', 'Jhelum', 'Mianwali', 'Bhakkar', 'Layyah',
    'Chiniot', 'Khushab', 'Toba Tek Singh', 'Gojra', 'Samundri', 'Jaranwala', 'Tandlianwala',
    'Pakpattan', 'Arifwala', 'Chichawatni', 'Depalpur', 'Rajanpur', 'Kot Addu', 'Sadiqabad',
    'Khanpur', 'Liaquatpur', 'Yazman', 'Ahmedpur East', 'Alipur', 'Daska', 'Wazirabad',
  ],
  Sindh: [
    'Karachi', 'Hyderabad', 'Sukkur', 'Larkana', 'Mirpur Khas', 'Nawabshah', 'Khairpur',
    'Badin', 'Thatta', 'Sanghar', 'Dadu', 'Ghotki', 'Shikarpur', 'Jacobabad', 'Umerkot',
    'Tando Allahyar', 'Tando Muhammad Khan', 'Matiari', 'Mithi', 'Naushahro Feroze',
  ],
  'Khyber Pakhtunkhwa': [
    'Peshawar', 'Mardan', 'Swabi', 'Charsadda', 'Nowshera', 'Dera Ismail Khan', 'Mingora',
    'Mansehra', 'Abbottabad', 'Haripur', 'Bannu', 'Kohat', 'Chitral', 'Swat',
  ],
  Balochistan: ['Quetta', 'Pishin', 'Zhob', 'Turbat', 'Sibi', 'Khuzdar', 'Mastung', 'Loralai', 'Chaman'],
  'Gilgit-Baltistan': ['Gilgit', 'Skardu', 'Hunza'],
  'Azad Kashmir': ['Muzaffarabad', 'Mirpur', 'Kotli'],
}

const aliases = {
  'Dera Ghazi Khan': ['dg khan', 'dgk'], 'Dera Ismail Khan': ['di khan'],
  'Rahim Yar Khan': ['ryk', 'rahimyar khan'], 'Rawalpindi': ['pindi'],
  'Multan': ['ملتان'], 'Lahore': ['لاہور'], 'Islamabad': ['اسلام آباد'], 'Karachi': ['کراچی'],
}

const places = Object.entries(regions).flatMap(([region, names]) => names.map(name => ({
  description: [name, region, 'Pakistan'].join(', '),
  terms: [name.toLowerCase(), ...(aliases[name] ?? [])],
})))

export function localPlaces(query) {
  const term = query.replaceAll('.', '').split(',')[0].trim()
  if (term.length < 2) return []
  const starts = place => place.terms.some(value => value.startsWith(term))
  const contains = place => place.terms.some(value => value.includes(term))
  return places.filter(contains).sort((a, b) => Number(starts(b)) - Number(starts(a)))
    .slice(0, 5).map(({ description }) => ({ description, placeId: null }))
}
