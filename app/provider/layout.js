import ProviderConsultantMount from './ProviderConsultantMount';
import DemoBanner from './DemoBanner';
import ServiceStatusBanner from './ServiceStatusBanner';

export default function ProviderLayout({ children }) {
  return (
    <>
      <ServiceStatusBanner variant="admin" />
      <DemoBanner />
      {children}
      <ProviderConsultantMount />
    </>
  );
}
