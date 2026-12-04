/* ===========================================================================
   The state's cities, bundled - the last resort that is ALWAYS there.

   PM report 2026-12-04, verbatim: "Pls show all the cities for the selected
   state" (screenshot "Screenshot 2026-12-04 at 5.50.50 PM": Karnataka was
   picked and the city dropdown offered exactly one city, Bengaluru).
   The live chain (Overpass, then Wikidata, then Google) had failed on the
   PM's machine, and the honest degradation left only the REGISTRY's
   single city for the state. The earlier PM rule ("ALL THE CITIES MUST
   ALWAYS BE FETCHED FOR THE SELECTED STATE AND POPULATED") has the word
   ALWAYS in it; a list that needs three external services to answer is
   not always. So this file answers when they cannot.

   What this is: the state's significant cities and towns - its district
   headquarters and major towns - shipped as DATA inside the app. It is
   not "every village"; it is every city a person moving to the state
   could reasonably name, with a position good enough for the generous
   bounding box a live city registers with. It is a FLOOR, never a
   ceiling: when any live source answers, its longer list wins, and this
   baseline only fills the gap.

   Honesty rules it keeps:
   - It is DATA, not code: one row per city, no branch anywhere.
   - The registry's checked cities still come first in the dropdown
     (mergeStateCities), and a registry city keeps its curated box.
   - It is served for ONE MINUTE at a time, exactly like a failed live
     fetch: the next render retries the live sources, so the baseline
     never masks a recoverable outage.
   - A baseline city picked from the dropdown registers exactly like a
     live city (store.applyOnboardingAnswers -> registerLiveCity), so
     areas, map and travel work offline too.
   =========================================================================== */

import type { RawStateCity } from "./stateCities.ts";

/* [name, latitude, longitude] - the position is the city's own, to two
   decimals: the box a live city gets is ±0.25 degrees, so a street-level
   exact position is not needed, and every entry sits inside India. */
type BaselineRow = readonly [string, number, number];

export const BASELINE_STATE_CITIES: Readonly<Record<string, readonly BaselineRow[]>> = {
  "Andhra Pradesh": [
    ["Visakhapatnam", 17.69, 83.22], ["Vijayawada", 16.51, 80.65], ["Guntur", 16.31, 80.43],
    ["Nellore", 14.44, 79.99], ["Kurnool", 15.83, 78.04], ["Tirupati", 13.63, 79.42],
    ["Rajahmundry", 17.00, 81.78], ["Kakinada", 16.99, 82.25], ["Kadapa", 14.47, 78.82],
    ["Anantapur", 14.68, 77.60], ["Eluru", 16.71, 81.10], ["Ongole", 15.50, 80.05],
    ["Srikakulam", 18.30, 83.90], ["Vizianagaram", 18.11, 83.41], ["Machilipatnam", 16.17, 81.14],
    ["Chittoor", 13.33, 79.11], ["Hindupur", 13.83, 77.49], ["Proddatur", 14.75, 78.55],
    ["Tenali", 16.24, 80.64], ["Amaravati", 16.54, 80.51],
  ],
  "Arunachal Pradesh": [
    ["Itanagar", 27.10, 93.62], ["Naharlagun", 27.10, 93.70], ["Pasighat", 28.07, 95.33],
    ["Tawang", 27.59, 91.87], ["Ziro", 27.54, 93.83], ["Bomdila", 27.26, 92.41],
    ["Tezu", 27.92, 96.17], ["Seppa", 27.13, 93.03], ["Roing", 28.14, 95.84],
    ["Namsai", 27.67, 95.42], ["Changlang", 27.33, 95.72], ["Aalo", 28.37, 94.73],
    ["Khonsa", 27.02, 95.56], ["Deomali", 27.16, 95.13], ["Doimukh", 27.16, 93.75],
  ],
  Assam: [
    ["Guwahati", 26.14, 91.74], ["Silchar", 24.83, 92.77], ["Dibrugarh", 27.47, 94.91],
    ["Jorhat", 26.75, 94.22], ["Nagaon", 26.35, 92.68], ["Tinsukia", 27.49, 95.36],
    ["Tezpur", 26.63, 92.80], ["Bongaigaon", 26.48, 90.55], ["Dhubri", 26.02, 89.98],
    ["Diphu", 25.84, 93.43], ["Goalpara", 26.17, 90.63], ["Sivasagar", 26.98, 94.63],
    ["Karimganj", 24.87, 92.35], ["Barpeta", 26.32, 91.00], ["Dhemaji", 27.58, 94.58],
    ["Mangaldoi", 26.44, 92.03], ["Nalbari", 26.44, 91.44], ["Lumding", 25.75, 93.17],
    ["Haflong", 25.19, 93.01],
  ],
  Bihar: [
    ["Patna", 25.59, 85.14], ["Gaya", 24.79, 85.00], ["Bhagalpur", 25.24, 87.00],
    ["Muzaffarpur", 26.12, 85.36], ["Darbhanga", 26.15, 85.90], ["Purnia", 25.78, 87.47],
    ["Bihar Sharif", 25.20, 85.52], ["Arrah", 25.56, 84.66], ["Begusarai", 25.42, 86.13],
    ["Katihar", 25.54, 87.58], ["Chhapra", 25.78, 84.75], ["Danapur", 25.63, 85.05],
    ["Saharsa", 25.88, 86.60], ["Sasaram", 24.95, 84.15], ["Hajipur", 25.69, 85.21],
    ["Dehri", 24.90, 84.18], ["Siwan", 26.22, 84.36], ["Motihari", 26.65, 84.92],
    ["Samastipur", 25.86, 85.78], ["Jamalpur", 25.31, 86.49], ["Jehanabad", 25.21, 84.99],
    ["Aurangabad", 24.75, 84.37], ["Nawada", 24.89, 85.54], ["Buxar", 25.56, 83.98],
    ["Kishanganj", 26.10, 87.95], ["Madhubani", 26.35, 86.07], ["Sitamarhi", 26.59, 85.49],
    ["Araria", 26.15, 87.52], ["Munger", 25.38, 86.47], ["Gopalganj", 26.47, 84.44],
    ["Lakhisarai", 25.17, 86.09], ["Supaul", 26.05, 86.58],
  ],
  Chhattisgarh: [
    ["Raipur", 21.25, 81.63], ["Bhilai", 21.19, 81.35], ["Bilaspur", 22.08, 82.15],
    ["Korba", 22.35, 82.68], ["Durg", 21.19, 81.28], ["Rajnandgaon", 21.10, 81.03],
    ["Jagdalpur", 19.09, 82.02], ["Raigarh", 21.90, 83.40], ["Ambikapur", 23.10, 83.20],
    ["Dhamtari", 20.71, 81.55], ["Mahasamund", 21.11, 82.10], ["Kanker", 20.27, 81.49],
    ["Balod", 20.71, 81.53], ["Bhatapara", 21.73, 81.93], ["Champa", 22.03, 82.65],
  ],
  Goa: [
    ["Panaji", 15.50, 73.83], ["Margao", 15.27, 73.96], ["Vasco da Gama", 15.40, 73.81],
    ["Mapusa", 15.60, 73.82], ["Ponda", 15.40, 74.01], ["Porvorim", 15.52, 73.83],
    ["Calangute", 15.54, 73.76], ["Quepem", 15.33, 74.05],
  ],
  Gujarat: [
    ["Ahmedabad", 23.03, 72.58], ["Surat", 21.17, 72.83], ["Vadodara", 22.31, 73.19],
    ["Rajkot", 22.30, 70.80], ["Bhavnagar", 21.76, 72.15], ["Jamnagar", 22.47, 70.07],
    ["Junagadh", 21.52, 70.46], ["Gandhinagar", 23.22, 72.65], ["Gandhidham", 23.08, 70.13],
    ["Anand", 22.56, 72.95], ["Navsari", 20.95, 72.94], ["Morbi", 22.81, 70.84],
    ["Nadiad", 22.69, 72.86], ["Surendranagar", 22.73, 71.65], ["Bharuch", 21.71, 72.99],
    ["Mehsana", 23.59, 72.37], ["Bhuj", 23.25, 69.67], ["Porbandar", 21.64, 69.61],
    ["Palanpur", 24.17, 72.43], ["Valsad", 20.62, 72.93], ["Vapi", 20.37, 72.90],
    ["Veraval", 20.91, 70.37], ["Godhra", 22.78, 73.61], ["Patan", 23.85, 72.12],
    ["Botad", 22.17, 71.67], ["Amreli", 21.60, 71.22], ["Dahod", 22.84, 74.25],
    ["Himatnagar", 23.60, 72.97], ["Jetpur", 21.76, 70.02], ["Kalol", 23.25, 72.50],
  ],
  Haryana: [
    ["Gurugram", 28.47, 77.03], ["Faridabad", 28.41, 77.31], ["Panipat", 29.39, 76.97],
    ["Ambala", 30.38, 76.78], ["Yamunanagar", 30.13, 77.29], ["Rohtak", 28.90, 76.57],
    ["Hisar", 29.15, 75.72], ["Karnal", 29.69, 76.99], ["Sonipat", 28.99, 77.02],
    ["Panchkula", 30.70, 76.72], ["Bhiwani", 28.79, 76.14], ["Sirsa", 29.53, 75.03],
    ["Bahadurgarh", 28.69, 76.94], ["Jind", 29.32, 76.32], ["Kurukshetra", 29.97, 76.88],
    ["Kaithal", 29.80, 76.40], ["Rewari", 28.20, 76.62], ["Palwal", 28.14, 77.33],
    ["Narnaul", 28.04, 76.11], ["Nuh", 27.86, 77.07],
  ],
  "Himachal Pradesh": [
    ["Shimla", 31.10, 77.17], ["Dharamshala", 32.22, 76.32], ["Solan", 30.90, 77.10],
    ["Mandi", 31.71, 76.93], ["Kullu", 31.96, 77.11], ["Bilaspur", 31.34, 76.76],
    ["Hamirpur", 31.69, 76.52], ["Una", 31.47, 76.28], ["Chamba", 32.55, 76.13],
    ["Kangra", 32.07, 76.27], ["Palampur", 32.11, 76.54], ["Nahan", 30.56, 77.30],
    ["Parwanoo", 30.84, 76.94], ["Baddi", 30.96, 76.65], ["Reckong Peo", 31.54, 78.27],
    ["Keylong", 32.57, 77.03],
  ],
  Jharkhand: [
    ["Ranchi", 23.34, 85.31], ["Jamshedpur", 22.80, 86.20], ["Dhanbad", 23.80, 86.44],
    ["Bokaro Steel City", 23.67, 86.15], ["Deoghar", 24.48, 86.70], ["Hazaribagh", 23.99, 85.36],
    ["Giridih", 24.18, 86.30], ["Ramgarh", 23.63, 85.52], ["Medininagar", 24.03, 84.07],
    ["Chaibasa", 22.55, 85.80], ["Dumka", 24.27, 87.25], ["Sahibganj", 25.25, 87.65],
    ["Godda", 24.83, 87.21], ["Chatra", 24.21, 84.87], ["Gumla", 23.04, 84.54],
    ["Koderma", 24.43, 85.59], ["Lohardaga", 23.43, 84.68], ["Pakur", 24.64, 87.85],
    ["Simdega", 22.62, 84.51],
  ],
  Karnataka: [
    ["Bengaluru", 12.97, 77.60], ["Mysuru", 12.30, 76.64], ["Hubballi", 15.36, 75.12],
    ["Mangaluru", 12.87, 74.84], ["Belagavi", 15.85, 74.50], ["Davanagere", 14.47, 75.92],
    ["Ballari", 15.14, 76.92], ["Vijayapura", 16.83, 75.71], ["Shivamogga", 13.93, 75.56],
    ["Tumakuru", 13.34, 77.10], ["Raichur", 16.21, 77.36], ["Bidar", 17.91, 77.52],
    ["Hosapete", 15.27, 76.39], ["Kalaburagi", 17.33, 76.83], ["Hassan", 13.01, 76.10],
    ["Udupi", 13.34, 74.75], ["Chitradurga", 14.23, 76.40], ["Kolar", 13.14, 78.13],
    ["Kolar Gold Fields", 12.96, 78.27], ["Chikkamagaluru", 13.32, 75.77],
    ["Mandya", 12.52, 76.90], ["Chikkaballapur", 13.43, 78.29], ["Gadag", 15.43, 75.63],
    ["Ranebennur", 14.71, 75.62], ["Ramanagara", 12.72, 77.39], ["Yadgir", 16.77, 77.14],
    ["Bagalkot", 16.18, 75.70], ["Karwar", 14.81, 74.13], ["Madikeri", 12.42, 75.74],
    ["Chamarajanagar", 11.92, 76.41], ["Haveri", 14.79, 75.40], ["Gangavathi", 15.16, 76.43],
    ["Sirsi", 14.62, 74.85],
  ],
  Kerala: [
    ["Thiruvananthapuram", 8.52, 76.94], ["Kochi", 9.93, 76.27], ["Kozhikode", 11.26, 75.78],
    ["Kollam", 8.89, 76.61], ["Thrissur", 10.53, 76.21], ["Kannur", 11.87, 75.37],
    ["Alappuzha", 9.50, 76.34], ["Palakkad", 10.78, 76.65], ["Kottayam", 9.59, 76.52],
    ["Malappuram", 11.07, 76.07], ["Ponnani", 10.78, 75.92], ["Tirur", 10.53, 75.92],
    ["Kasaragod", 12.50, 74.99], ["Kanhangad", 12.30, 75.10], ["Payyannur", 12.10, 75.21],
    ["Taliparamba", 12.04, 75.35], ["Vadakara", 11.60, 75.59], ["Thalassery", 11.75, 75.49],
    ["Perinthalmanna", 10.97, 76.23], ["Manjeri", 11.12, 76.13], ["Ottapalam", 10.77, 76.38],
    ["Changanassery", 9.44, 76.54], ["Chengannur", 9.32, 76.62], ["Pathanamthitta", 9.26, 76.79],
    ["Punalur", 9.02, 76.93], ["Kottarakkara", 8.99, 76.75], ["Kayamkulam", 9.17, 76.50],
    ["Neyyattinkara", 8.40, 77.11], ["Attingal", 8.69, 76.82],
  ],
  "Madhya Pradesh": [
    ["Indore", 22.72, 75.86], ["Bhopal", 23.26, 77.41], ["Jabalpur", 23.18, 79.99],
    ["Gwalior", 26.22, 78.18], ["Ujjain", 23.18, 75.78], ["Sagar", 23.84, 78.73],
    ["Dewas", 22.96, 76.06], ["Ratlam", 23.33, 75.04], ["Rewa", 24.53, 81.30],
    ["Katni", 23.83, 80.39], ["Singrauli", 24.19, 82.66], ["Burhanpur", 21.31, 76.23],
    ["Khandwa", 21.83, 76.35], ["Morena", 26.50, 78.23], ["Bhind", 26.56, 78.79],
    ["Chhindwara", 22.06, 78.94], ["Guna", 24.65, 77.31], ["Shivpuri", 25.42, 77.66],
    ["Vidisha", 23.52, 77.81], ["Chhatarpur", 24.92, 79.59], ["Damoh", 23.83, 79.44],
    ["Mandsaur", 24.07, 75.07], ["Khargone", 21.82, 75.61], ["Neemuch", 24.47, 74.87],
    ["Narmadapuram", 22.75, 77.72], ["Itarsi", 22.61, 77.76], ["Sehore", 23.20, 77.09],
    ["Seoni", 22.09, 79.54], ["Betul", 21.90, 77.97], ["Datia", 25.67, 78.46],
    ["Satna", 24.60, 80.83], ["Maihar", 24.26, 80.75], ["Panna", 24.43, 80.20],
  ],
  Maharashtra: [
    ["Mumbai", 19.08, 72.88], ["Pune", 18.52, 73.86], ["Nagpur", 21.15, 79.09],
    ["Thane", 19.22, 72.98], ["Kalyan-Dombivli", 19.24, 73.13], ["Nashik", 19.99, 73.79],
    ["Aurangabad", 19.88, 75.34], ["Navi Mumbai", 19.03, 73.02], ["Solapur", 17.66, 75.91],
    ["Vasai-Virar", 19.39, 72.84], ["Amravati", 20.93, 77.75], ["Kolhapur", 16.70, 74.24],
    ["Nanded", 19.15, 77.30], ["Sangli", 16.85, 74.57], ["Malegaon", 20.55, 74.53],
    ["Jalgaon", 21.01, 75.56], ["Akola", 20.70, 77.00], ["Latur", 18.40, 76.58],
    ["Dhule", 20.90, 74.77], ["Ahmednagar", 19.09, 74.74], ["Chandrapur", 19.97, 79.30],
    ["Parbhani", 19.27, 76.78], ["Ichalkaranji", 16.70, 74.46], ["Jalna", 19.84, 75.88],
    ["Bhusawal", 21.04, 75.78], ["Panvel", 18.99, 73.11], ["Satara", 17.69, 74.00],
    ["Beed", 18.99, 75.76], ["Yavatmal", 20.39, 78.13], ["Dharashiv", 18.19, 76.04],
    ["Nandurbar", 21.37, 74.24], ["Wardha", 20.75, 78.60], ["Udgir", 18.39, 77.11],
    ["Gondia", 21.46, 80.19], ["Hinganghat", 20.56, 78.13],
  ],
  Manipur: [
    ["Imphal", 24.82, 93.94], ["Thoubal", 24.63, 94.01], ["Churachandpur", 24.33, 93.68],
    ["Kakching", 24.50, 93.98], ["Mayang Imphal", 24.61, 93.89], ["Moirang", 24.50, 93.78],
    ["Bishnupur", 24.62, 93.78], ["Ukhrul", 25.05, 94.36], ["Senapati", 25.25, 94.30],
    ["Chandel", 24.23, 93.99], ["Tamenglong", 24.95, 93.60],
  ],
  Meghalaya: [
    ["Shillong", 25.57, 91.88], ["Tura", 25.51, 90.20], ["Jowai", 25.45, 92.20],
    ["Nongstoin", 25.53, 91.26], ["Williamnagar", 25.88, 90.58], ["Baghmara", 25.09, 90.63],
    ["Nongpoh", 25.90, 91.88], ["Mairang", 25.60, 91.60], ["Cherrapunji", 25.28, 91.70],
  ],
  Mizoram: [
    ["Aizawl", 23.73, 92.72], ["Lunglei", 22.88, 92.73], ["Champhai", 23.47, 93.33],
    ["Kolasib", 24.22, 92.72], ["Serchhip", 23.31, 92.83], ["Saiha", 22.49, 92.98],
    ["Mamit", 23.92, 92.49], ["Lawngtlai", 22.52, 92.90], ["Khawzawl", 23.33, 93.07],
  ],
  Nagaland: [
    ["Kohima", 25.67, 94.11], ["Dimapur", 25.90, 93.73], ["Mokokchung", 26.32, 94.53],
    ["Tuensang", 26.24, 94.83], ["Wokha", 26.17, 94.25], ["Zunheboto", 26.03, 94.52],
    ["Mon", 26.72, 95.05], ["Phek", 25.67, 94.43], ["Kiphire", 25.45, 94.77],
    ["Peren", 25.55, 93.08], ["Longleng", 26.08, 94.88],
  ],
  Odisha: [
    ["Bhubaneswar", 20.30, 85.82], ["Cuttack", 20.46, 85.88], ["Rourkela", 22.26, 84.85],
    ["Brahmapur", 19.31, 84.79], ["Sambalpur", 21.47, 83.97], ["Puri", 19.81, 85.83],
    ["Balasore", 21.49, 86.93], ["Baripada", 21.94, 86.72], ["Bhadrak", 21.05, 86.50],
    ["Jharsuguda", 21.86, 84.03], ["Jeypore", 18.86, 82.57], ["Angul", 20.84, 85.10],
    ["Dhenkanal", 20.67, 85.60], ["Kendujhar", 21.42, 85.58], ["Rayagada", 19.17, 83.42],
    ["Balangir", 20.71, 83.48], ["Bargarh", 21.33, 83.62], ["Nabarangpur", 20.13, 82.55],
    ["Phulbani", 20.47, 84.24], ["Khordha", 20.18, 85.62], ["Paradip", 20.32, 86.61],
    ["Koraput", 18.81, 82.71], ["Sundargarh", 22.11, 84.03], ["Malkangiri", 18.35, 81.95],
    ["Kendrapara", 20.50, 86.42], ["Jagatsinghpur", 20.27, 86.17], ["Jajpur", 20.80, 86.33],
  ],
  Punjab: [
    ["Ludhiana", 30.90, 75.85], ["Amritsar", 31.63, 74.87], ["Jalandhar", 31.33, 75.58],
    ["Patiala", 30.34, 76.39], ["Bathinda", 30.21, 74.95], ["Mohali", 30.70, 76.72],
    ["Hoshiarpur", 31.53, 75.91], ["Batala", 31.82, 75.20], ["Pathankot", 32.27, 75.65],
    ["Moga", 30.80, 75.17], ["Abohar", 30.14, 74.20], ["Malerkotla", 30.53, 75.88],
    ["Khanna", 30.70, 76.22], ["Phagwara", 31.22, 75.77], ["Muktsar", 30.47, 74.52],
    ["Barnala", 30.37, 75.55], ["Rajpura", 30.48, 76.59], ["Ferozepur", 30.92, 74.61],
    ["Fazilka", 30.40, 74.03], ["Sangrur", 30.24, 75.84], ["Gurdaspur", 32.04, 75.40],
    ["Kapurthala", 31.38, 75.38], ["Rupnagar", 30.97, 76.53], ["Mansa", 29.99, 75.15],
    ["Faridkot", 30.68, 74.75], ["Nawanshahr", 31.11, 76.11],
  ],
  Rajasthan: [
    ["Jaipur", 26.91, 75.79], ["Jodhpur", 26.29, 73.02], ["Udaipur", 24.58, 73.71],
    ["Kota", 25.18, 75.83], ["Bikaner", 28.02, 73.31], ["Ajmer", 26.45, 74.64],
    ["Bhilwara", 25.35, 74.63], ["Alwar", 27.55, 76.60], ["Bharatpur", 27.22, 77.49],
    ["Sikar", 27.61, 75.14], ["Pali", 25.77, 73.32], ["Sri Ganganagar", 29.90, 73.88],
    ["Kishangarh", 26.59, 74.86], ["Baran", 25.10, 76.51], ["Dhaulpur", 26.70, 77.60],
    ["Tonk", 26.16, 75.79], ["Beawar", 26.10, 74.32], ["Hanumangarh", 29.58, 74.32],
    ["Sawai Madhopur", 26.01, 76.36], ["Churu", 28.30, 74.97], ["Jhunjhunu", 28.13, 75.40],
    ["Banswara", 23.55, 74.44], ["Chittorgarh", 24.88, 74.63], ["Nagaur", 27.20, 73.73],
    ["Jaisalmer", 26.92, 70.92], ["Barmer", 25.75, 71.39], ["Dausa", 26.89, 76.34],
    ["Dungarpur", 23.84, 73.71], ["Sirohi", 24.88, 72.86], ["Jhalawar", 24.60, 76.16],
    ["Bundi", 25.44, 75.64],
  ],
  Sikkim: [
    ["Gangtok", 27.33, 88.61], ["Namchi", 27.17, 88.36], ["Gyalshing", 27.28, 88.26],
    ["Mangan", 27.51, 88.53], ["Jorethang", 27.38, 88.28], ["Rangpo", 27.19, 88.58],
    ["Singtam", 27.35, 88.60], ["Pakyong", 27.32, 88.65], ["Soreng", 27.31, 88.13],
  ],
  "Tamil Nadu": [
    ["Chennai", 13.08, 80.27], ["Coimbatore", 11.02, 76.96], ["Madurai", 9.93, 78.12],
    ["Tiruchirappalli", 10.79, 78.70], ["Salem", 11.66, 78.15], ["Tirunelveli", 8.71, 77.73],
    ["Tiruppur", 11.11, 77.34], ["Vellore", 12.92, 79.13], ["Erode", 11.34, 77.72],
    ["Thoothukudi", 8.76, 78.13], ["Dindigul", 10.36, 77.98], ["Thanjavur", 10.79, 79.14],
    ["Ranipet", 12.93, 79.33], ["Sivakasi", 9.45, 77.80], ["Karur", 10.96, 78.08],
    ["Udhagamandalam", 11.41, 76.70], ["Hosur", 12.74, 77.85], ["Nagercoil", 8.18, 77.41],
    ["Kanchipuram", 12.83, 79.70], ["Cuddalore", 11.75, 79.75], ["Kumbakonam", 10.96, 79.38],
    ["Tiruvannamalai", 12.23, 79.07], ["Pollachi", 10.66, 77.01], ["Rajapalayam", 9.52, 77.55],
    ["Pudukkottai", 10.38, 78.82], ["Neyveli", 11.54, 79.48], ["Nagapattinam", 10.77, 79.84],
    ["Rameswaram", 9.29, 79.31], ["Kanyakumari", 8.09, 77.54], ["Krishnagiri", 12.52, 78.21],
    ["Virudhunagar", 9.59, 77.96], ["Karaikudi", 10.07, 78.77],
  ],
  Telangana: [
    ["Hyderabad", 17.39, 78.49], ["Warangal", 17.98, 79.59], ["Nizamabad", 18.67, 78.10],
    ["Karimnagar", 18.44, 79.13], ["Ramagundam", 18.76, 79.48], ["Khammam", 17.25, 80.15],
    ["Mahbubnagar", 16.74, 77.98], ["Nalgonda", 17.05, 79.27], ["Adilabad", 19.66, 78.53],
    ["Suryapet", 17.14, 79.62], ["Miryalaguda", 16.87, 79.57], ["Jagtial", 18.79, 79.04],
    ["Mancherial", 18.87, 79.44], ["Kamareddy", 18.32, 78.33], ["Siddipet", 18.10, 78.85],
    ["Sircilla", 18.38, 78.83], ["Bhadrachalam", 17.67, 80.89], ["Nagarkurnool", 16.48, 78.53],
    ["Vikarabad", 17.34, 77.91], ["Sangareddy", 17.62, 78.08], ["Medak", 18.05, 78.27],
    ["Zaheerabad", 17.68, 77.60], ["Tandur", 17.24, 77.58], ["Bodhan", 18.67, 77.94],
  ],
  Tripura: [
    ["Agartala", 23.84, 91.28], ["Udaipur", 23.53, 91.48], ["Dharmanagar", 24.17, 91.98],
    ["Kailasahar", 24.33, 92.00], ["Belonia", 23.25, 91.44], ["Khowai", 23.73, 91.55],
    ["Ambassa", 23.92, 91.85], ["Teliamura", 23.83, 91.62], ["Bishalgarh", 23.68, 91.54],
    ["Sabroom", 22.99, 91.52], ["Amarpur", 23.53, 91.63],
  ],
  "Uttar Pradesh": [
    ["Lucknow", 26.85, 80.95], ["Kanpur", 26.45, 80.33], ["Agra", 27.18, 78.01],
    ["Varanasi", 25.32, 82.99], ["Prayagraj", 25.44, 81.85], ["Meerut", 28.98, 77.71],
    ["Noida", 28.57, 77.39], ["Ghaziabad", 28.67, 77.42], ["Bareilly", 28.37, 79.43],
    ["Aligarh", 27.90, 78.07], ["Moradabad", 28.84, 78.77], ["Saharanpur", 29.97, 77.55],
    ["Gorakhpur", 26.76, 83.37], ["Firozabad", 27.15, 78.40], ["Jhansi", 25.45, 78.57],
    ["Muzaffarnagar", 29.48, 77.71], ["Mathura", 27.49, 77.67], ["Rampur", 28.81, 79.03],
    ["Shahjahanpur", 27.88, 79.90], ["Farrukhabad", 27.39, 79.57], ["Mau", 25.94, 83.66],
    ["Hapur", 28.73, 77.78], ["Etawah", 26.78, 79.02], ["Mirzapur", 25.15, 82.57],
    ["Bulandshahr", 28.41, 77.84], ["Sambhal", 28.58, 78.55], ["Jaunpur", 25.75, 82.68],
    ["Lakhimpur", 28.44, 80.78], ["Mainpuri", 27.23, 79.03], ["Badaun", 28.04, 79.12],
    ["Azamgarh", 26.07, 83.18], ["Banda", 25.48, 80.33], ["Barabanki", 26.77, 81.20],
    ["Hardoi", 27.42, 80.12], ["Fatehpur", 25.93, 80.80], ["Deoria", 26.50, 83.78],
    ["Orai", 25.99, 79.53], ["Etah", 27.56, 78.66], ["Raebareli", 26.23, 81.24],
    ["Sitapur", 27.57, 80.68], ["Bahraich", 27.57, 81.60], ["Gonda", 27.13, 81.96],
    ["Sultanpur", 26.26, 82.07], ["Ghazipur", 25.58, 83.58], ["Bijnor", 29.37, 78.13],
    ["Pilibhit", 28.63, 79.80], ["Hathras", 27.60, 78.05], ["Amethi", 26.50, 81.85],
  ],
  Uttarakhand: [
    ["Dehradun", 30.32, 78.03], ["Haridwar", 29.95, 78.16], ["Roorkee", 29.85, 77.89],
    ["Haldwani", 29.22, 79.51], ["Rudrapur", 28.98, 79.40], ["Kashipur", 29.21, 78.96],
    ["Rishikesh", 30.09, 78.27], ["Nainital", 29.38, 79.45], ["Mussoorie", 30.46, 78.07],
    ["Pithoragarh", 29.58, 80.22], ["Almora", 29.60, 79.65], ["Kotdwar", 29.75, 78.52],
    ["Srinagar", 30.22, 78.78], ["New Tehri", 30.38, 78.48], ["Champawat", 29.34, 80.09],
    ["Uttarkashi", 30.73, 78.44], ["Bageshwar", 29.84, 79.77], ["Ranikhet", 29.64, 79.43],
    ["Joshimath", 30.55, 79.56], ["Gopeshwar", 30.28, 79.33], ["Tanakpur", 29.07, 80.11],
  ],
  "West Bengal": [
    ["Kolkata", 22.57, 88.36], ["Howrah", 22.59, 88.31], ["Asansol", 23.68, 86.99],
    ["Siliguri", 26.73, 88.40], ["Durgapur", 23.55, 87.29], ["Bardhaman", 23.24, 87.86],
    ["Malda", 25.01, 88.14], ["Baharampur", 24.10, 88.25], ["Habra", 22.83, 88.92],
    ["Kharagpur", 22.35, 87.23], ["Shantipur", 23.25, 88.43], ["Medinipur", 22.43, 87.32],
    ["Raiganj", 25.62, 88.12], ["Krishnanagar", 23.40, 88.49], ["Nabadwip", 23.41, 88.38],
    ["Balurghat", 25.22, 88.77], ["Basirhat", 22.66, 88.87], ["Bankura", 23.23, 87.07],
    ["Darjeeling", 27.04, 88.26], ["Alipurduar", 26.49, 89.53], ["Purulia", 23.33, 86.36],
    ["Jalpaiguri", 26.52, 88.73], ["Bishnupur", 23.07, 87.32], ["Bolpur", 23.67, 87.72],
    ["Suri", 23.91, 87.53], ["Ranaghat", 23.12, 88.58], ["Haldia", 22.06, 88.11],
    ["Kalyani", 22.98, 88.45], ["Digha", 21.63, 87.51],
  ],
  "Andaman and Nicobar Islands": [
    ["Port Blair", 11.62, 92.74], ["Rangat", 12.50, 92.94], ["Swaraj Dweep", 12.02, 93.01],
    ["Shaheed Dweep", 11.96, 93.05], ["Diglipur", 13.24, 93.01],
  ],
  Chandigarh: [["Chandigarh", 30.73, 76.78]],
  "Dadra and Nagar Haveli and Daman and Diu": [
    ["Daman", 20.42, 72.83], ["Silvassa", 20.27, 73.02], ["Diu", 20.71, 70.99],
    ["Dadra", 20.32, 73.00],
  ],
  Delhi: [["Delhi", 28.61, 77.21]],
  "Jammu and Kashmir": [
    ["Srinagar", 34.08, 74.80], ["Jammu", 32.73, 74.86], ["Anantnag", 33.73, 75.15],
    ["Baramulla", 34.20, 74.34], ["Udhampur", 32.92, 75.13], ["Kathua", 32.37, 75.52],
    ["Sopore", 34.30, 74.47], ["Kulgam", 33.64, 75.01], ["Budgam", 34.01, 74.72],
    ["Kupwara", 34.52, 74.03], ["Rajouri", 33.38, 74.30], ["Poonch", 33.77, 74.09],
    ["Doda", 33.13, 75.53], ["Kishtwar", 33.31, 75.77], ["Ramban", 33.24, 75.24],
    ["Reasi", 33.08, 74.83], ["Shopian", 33.72, 74.80], ["Ganderbal", 34.23, 74.77],
    ["Bandipora", 34.42, 74.65], ["Samba", 32.75, 75.12],
  ],
  Ladakh: [["Leh", 34.16, 77.58], ["Kargil", 34.56, 76.13]],
  Lakshadweep: [
    ["Kavaratti", 10.57, 72.64], ["Minicoy", 8.28, 73.04], ["Amini", 11.13, 72.44],
  ],
  Puducherry: [
    ["Puducherry", 11.94, 79.83], ["Karaikal", 10.92, 79.83], ["Mahe", 11.70, 75.54],
    ["Yanam", 16.73, 82.21],
  ],
};

/** The baseline for one state, in the RawStateCity shape the chain and the
    cache already speak: population is null, because a bundled row does not
    carry one - it only fills the dropdown when the live list could not. */
export function baselineStateCities(state: string): RawStateCity[] {
  const key = state.toLowerCase().replace(/\s+/g, " ").trim();
  const forExact = Object.entries(BASELINE_STATE_CITIES).find(
    ([name]) => name.toLowerCase().replace(/\s+/g, " ").trim() === key,
  );
  const rows = forExact?.[1] ?? [];
  return rows.map(([name, lat, lng]) => ({ name, lat, lng, population: null }));
}
