type Sample = { id: string; name: string; alt: string; aspect: number; by: string; page: string; licence: string; terms: string; changed: string };

const pexels = { licence: 'Pexels licence', terms: 'https://www.pexels.com/license/' };

// Real photos, all free to reuse. The older drawn samples stay in public/samples so shared links keep working.
export const SAMPLES: Sample[] = [
  { id: 'paints', name: 'The paint pots', alt: 'Four open paint pots and their four loose lids on brown paper, seen from above', aspect: 4 / 3, by: 'Anastasia Shuraeva', page: 'https://www.pexels.com/photo/a-close-up-shot-of-children-getting-jars-of-paint-6965354/', ...pexels, changed: 'cropped' },
  { id: 'lunchbox', name: 'The lunchbox', alt: 'An open lunchbox with its blue lid lying beside it, seen from above', aspect: 4 / 3, by: 'Towfiqu barbhuiya', page: 'https://www.pexels.com/photo/pasta-dish-and-broccoli-in-a-food-container-11452183/', ...pexels, changed: 'cropped' },
  { id: 'jar', name: 'The cream jar', alt: 'An open white jar of cream with its gold lid beside it, seen from above', aspect: 4 / 3, by: 'Cup of Couple', page: 'https://www.pexels.com/photo/top-view-of-a-container-with-cream-on-white-background-6963141/', ...pexels, changed: 'cropped' },
  { id: 'takeaway', name: 'The takeaway box', alt: 'A clear plastic tub and its lid side by side, seen from above', aspect: 1280 / 921, by: 'BrokenSphere', page: 'https://commons.wikimedia.org/wiki/File:Rectangular_plastic_food_containers.JPG', licence: 'CC BY-SA 3.0', terms: 'https://creativecommons.org/licenses/by-sa/3.0/', changed: 'made smaller' },
];
