/** Chunky icons for the four numbers on phones and upright iPads. Drawn for Examly. */
import type { ReactNode } from 'react';

const Icon = ({ children }: { children: ReactNode }) => (
  <svg viewBox="0 0 48 48" fill="none" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">{children}</svg>
);

export const PaperIcon = () => <Icon>
  <path d="M7 14A9 9 0 0 1 16 5h12.500L41 17.500V36a9 9 0 0 1-9 9H16a9 9 0 0 1-9-9z" fill="#1559C9" />
  <path d="M7 11.500a9 9 0 0 1 9-9h12.300a4 4 0 0 1 2.800 1.200l8.700 8.700a4 4 0 0 1 1.200 2.800V32.500a9 9 0 0 1-9 9H16a9 9 0 0 1-9-9z" fill="#3F8CFF" />
  <path d="M28.500 2.500a4 4 0 0 1 2.600 1.200l8.700 8.700a4 4 0 0 1 1.200 2.600H33a4.500 4.500 0 0 1-4.500-4.500z" fill="#B9D8FF" />
  <path d="M13 14v-1.500A4 4 0 0 1 17 8.500h4" stroke="#93C1FF" strokeWidth="3.400" />
  <path d="M15.500 26l6 6L33 20.500" stroke="#fff" strokeWidth="6.200" />
</Icon>;

export const TrophyIcon = () => <Icon>
  <path d="M12 10.500H9.500a4 4 0 0 0-4 4c0 5.500 4 9.500 9.500 9.500M36 10.500h2.500a4 4 0 0 1 4 4c0 5.500-4 9.500-9.500 9.500" stroke="#E08A00" strokeWidth="5" />
  <path d="M24 30v7" stroke="#E08A00" strokeWidth="8" />
  <rect x="12" y="36" width="24" height="9" rx="4.500" fill="#E08A00" />
  <path d="M10 8a4 4 0 0 1 4-4h20a4 4 0 0 1 4 4v10.500a14 14 0 0 1-28 0z" fill="#FFC21F" />
  <path d="M10 15.500v3a14 14 0 0 0 28 0v-3a14 14 0 0 1-28 0z" fill="#FFA90A" />
  <path d="M16.500 10v6.500" stroke="#FFF0B8" strokeWidth="4" />
</Icon>;

export const ClockIcon = () => <Icon>
  <path d="M13.500 39.500l-3 4M34.500 39.500l3 4" stroke="#6534D9" strokeWidth="5.500" />
  <path d="M5.300 17.500A8.500 8.500 0 0 1 18 6.500zM42.700 17.500A8.500 8.500 0 0 0 30 6.500z" fill="#C2A8FF" stroke="#C2A8FF" strokeWidth="2.500" />
  <circle cx="24" cy="27" r="18" fill="#6534D9" />
  <circle cx="24" cy="24.500" r="18" fill="#8E63FF" />
  <path d="M10.300 21.500a14.600 14.600 0 0 1 6.200-9" stroke="#C9B3FF" strokeWidth="3.200" />
  <circle cx="24" cy="25.500" r="11.600" fill="#fff" />
  <path d="M24 19.500v6l4.200 2.800" stroke="#5426C4" strokeWidth="4.600" />
</Icon>;

export const FlameIcon = () => <Icon>
  <path d="M26.500 7C25.500 13 20.500 15.800 17.600 19.200 10 19.500 7 24 7 28.300 7 38 14.600 45.500 24 45.500S41 38 41 28.300C41 19.500 31.500 15.500 26.500 7z" fill="#E8480C" stroke="#E8480C" strokeWidth="2.500" />
  <path d="M26.500 3.500C25.500 10 20.500 12.800 17.600 16.200 16.300 15.600 15.600 14.300 15 13 10 16.500 7 21 7 26.800 7 36 14.600 42.500 24 42.500S41 36 41 26.800C41 16.500 31.500 12 26.500 3.500z" fill="#FF7A1F" stroke="#FF7A1F" strokeWidth="2.500" />
  <path d="M24.800 21.500c-1.200 4.500-7.600 6-7.600 11.800 0 4.200 3 6.700 7 6.700s7-2.700 7-6.900c0-5.200-5-7-6.400-11.600z" fill="#FFD43A" stroke="#FFD43A" strokeWidth="2.500" />
  <path d="M12.300 27.500c0-2.700 1-4.900 2.600-6.700" stroke="#FFC08A" strokeWidth="3.600" />
</Icon>;
