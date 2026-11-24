import { useNavigate } from 'react-router-dom';
import { tenantsApi } from '../api.js';
import TenantForm from '../components/TenantForm.jsx';

export default function TenantNewPage() {
  const nav = useNavigate();
  return (<><div className="pagehead"><div><h2>Register tenant</h2><p>Add contact details and an emergency contact</p></div></div>
    <TenantForm submitLabel="Register" onSubmit={async (f) => { const t = await tenantsApi.create(f); nav(`/tenants/${t._id}`); }} /></>);
}
