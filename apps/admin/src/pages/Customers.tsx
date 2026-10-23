import { vnd } from '../labels.ts';
import { useData } from '../state.tsx';

interface Customer {
  id: string;
  name: string;
  phone: string;
  address: string | null;
  order_count: number;
  total_spent: number;
}

export function Customers() {
  const { data } = useData((a) => a.query<Customer[]>('customers.list_customers'));
  return (
    <div className="page">
      <h1>Khách hàng</h1>
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Khách</th>
              <th>Địa chỉ</th>
              <th className="num">Số đơn</th>
              <th className="num">Đã mua</th>
            </tr>
          </thead>
          <tbody>
            {data?.map((c) => (
              <tr key={c.id}>
                <td>
                  {c.name}
                  <div className="muted small">{c.phone}</div>
                </td>
                <td className="small">{c.address}</td>
                <td className="num">{c.order_count}</td>
                <td className="num">{vnd(c.total_spent)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
