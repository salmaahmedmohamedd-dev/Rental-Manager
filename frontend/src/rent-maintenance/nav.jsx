const icon = (path) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d={path} />
  </svg>
);

const ICONS = {
  dashboard: icon('M3 13h8V3H3zM13 21h8v-10h-8zM3 21h8v-6H3zM13 3v6h8V3z'),
  rent: icon('M12 2v20M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6'),
  maintenance: icon('M14.7 6.3a4 4 0 0 0-5.4 5.4L3 18l3 3 6.3-6.3a4 4 0 0 0 5.4-5.4l-2.5 2.5-2.4-.6-.6-2.4z'),
  reports: icon('M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8zM14 2v6h6M8 13h8M8 17h5')
};

export function rmNavItems(role) {
  if (role === 'tenant') {
    return [
      { to: '/rent', label: 'My rent', icon: ICONS.rent },
      { to: '/maintenance', label: 'My requests', icon: ICONS.maintenance }
    ];
  }
  return [
    { to: '/dashboard', label: 'Dashboard', icon: ICONS.dashboard },
    { to: '/rent', label: 'Rent', icon: ICONS.rent },
    { to: '/maintenance', label: 'Maintenance', icon: ICONS.maintenance },
    { to: '/reports', label: 'Reports', icon: ICONS.reports }
  ];
}
