import CourseMenu, { Course } from './CourseMenu'

const COURSES: Course[] = [
  {
    title: 'Sashimi',
    dishes: [
      { name: 'Bluefin tuna', diet: ['DF'] },
      { name: 'Salmon', diet: ['DF'] },
      { name: 'Local catch', diet: ['DF'] },
    ],
  },
  {
    title: 'Makis',
    dishes: [
      { name: 'Spicy tuna with cucumber and avocado', diet: ['DF'] },
      { name: 'Salmon with cream cheese, cucumber and masago' },
      { name: 'BBQ eel with soy paper, avocado, cucumber and chipotle mayonnaise' },
    ],
  },
  {
    title: 'Rolls',
    dishes: [
      { name: 'California with cream cheese, avocado, kanikama and shrimp' },
      { name: 'Spicy tuna, avocado, cucumber and chives' },
      { name: 'Shrimp tempura, avocado, carrot and local catch', diet: ['DF'] },
      { name: 'Asparagus, dried tomato, avocado and cucumber', diet: ['DF', 'VG'] },
    ],
  },
  {
    title: 'Nigiri',
    dishes: [
      { name: 'Salmon', diet: ['DF'] },
      { name: 'Shrimp', diet: ['DF'] },
      { name: 'Tuna', diet: ['DF'] },
      { name: 'Local catch', diet: ['DF'] },
    ],
  },
]

export default function SushiMenu() {
  return <CourseMenu courses={COURSES} />
}
