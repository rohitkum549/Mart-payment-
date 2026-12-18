import { useState } from 'react';
import { Package, Pencil, Plus, QrCode } from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { api, type Product } from '../../../shared/platform';
import { itemLabel, offerLabel } from '../../../shared/labels.js';
import { money } from '../shared';
import { Modal } from '../Scanner';
import { Empty, Task, SearchBox, type Saved } from './staffShared';

// Display Indian store time regardless of the browser's configured time zone.
function inIndia(iso: string) {
  return new Date(Date.parse(iso) + 330 * 60_000).toISOString().slice(0, 16);
}

function Editor({ product, saved, close }: { product?: Product; saved: Saved; close: () => void }) {
  const [offer, setOffer] = useState(!!product?.offer);
  async function save(data: FormData) {
    const paise = (field: string) => Math.round(Number(data.get(field)) * 100);
    const pack: Product = {
      barcode: String(data.get('barcode')),
      name: String(data.get('name')),
      pack: String(data.get('pack')),
      category: String(data.get('category')),
      active: data.has('active'),
      price: paise('price'),
      stock: Number(data.get('stock')),
      image: product?.image ?? null,
      revision: product?.revision,
      offer: !offer
        ? null
        : {
            code: String(data.get('code')).toUpperCase(),
            price: paise('discounted'),
            expiresAt: new Date(data.get('expiry') + ':00+05:30').toISOString(),
          },
    };
    await api('/products/' + encodeURIComponent(pack.barcode), 'PUT', pack);
    return pack.name + ' saved.';
  }

  return (
    <Task
      title={product ? 'Edit product' : 'Add product'}
      save={save}
      submit="Save product"
      saved={saved}
      close={close}
    >
      <label>
        Barcode
        <input
          name="barcode"
          inputMode="numeric"
          pattern="[0-9]{4,18}"
          title="4 to 18 digits"
          required
          readOnly={!!product}
          defaultValue={product?.barcode}
        />
      </label>
      <label>
        Product name
        <input name="name" required maxLength={80} defaultValue={product?.name} />
      </label>
      <div className="desk-fields">
        <label>
          Pack size
          <input
            name="pack"
            required
            maxLength={40}
            defaultValue={product?.pack}
            placeholder="500 ml"
          />
        </label>
        <label>
          Category
          <input
            name="category"
            required
            maxLength={40}
            defaultValue={product?.category}
            placeholder="Dairy"
          />
        </label>
        <label>
          Price (₹)
          <input
            name="price"
            type="number"
            required
            step="0.01"
            min="0.01"
            max="100000"
            defaultValue={product && product.price / 100}
          />
        </label>
        <label>
          Stock
          <input name="stock" type="number" required min={0} defaultValue={product?.stock} />
        </label>
      </div>
      <label className="desk-check">
        <input type="checkbox" name="active" defaultChecked={product?.active ?? true} />
        Active on the shelf
      </label>
      <label className="desk-check">
        <input type="checkbox" checked={offer} onChange={(e) => setOffer(e.target.checked)} />
        Offer QR
      </label>
      {offer && (
        <>
          <div className="desk-fields">
            <label>
              Offer code
              <input
                name="code"
                required
                pattern={'[A-Za-z0-9_\\-]+'}
                maxLength={32}
                defaultValue={product?.offer?.code}
              />
            </label>
            <label>
              Offer price (₹)
              <input
                name="discounted"
                type="number"
                required
                step="0.01"
                min="0.01"
                max="100000"
                defaultValue={product?.offer ? product.offer.price / 100 : undefined}
              />
            </label>
          </div>
          <label>
            Expires at (IST)
            <input
              name="expiry"
              type="datetime-local"
              required
              defaultValue={product?.offer ? inIndia(product.offer.expiresAt) : undefined}
            />
          </label>
        </>
      )}
    </Task>
  );
}

function ProductCodes({
  code,
  product,
  close,
}: {
  code: string;
  product: Product;
  close: () => void;
}) {
  const { offer, barcode } = product;
  return (
    <Modal title="Shelf labels" onClose={close}>
      <p>
        {product.name} · {product.pack} · {code}
      </p>
      <div className="desk-codes">
        <div>
          <QRCodeSVG
            value={itemLabel(code, barcode)}
            title="Product QR"
            level="M"
            size={164}
            marginSize={4}
          />
          <strong>Regular · {money(product.price)}</strong>
        </div>
        {offer && Date.parse(offer.expiresAt) > Date.now() && (
          <div>
            <QRCodeSVG
              value={offerLabel(code, barcode, offer.code)}
              title="Offer QR"
              level="M"
              size={164}
              marginSize={4}
            />
            <strong>
              {offer.code} · {money(offer.price)}
            </strong>
            <small>Until {inIndia(offer.expiresAt).replace('T', ' ')} IST</small>
          </div>
        )}
      </div>
    </Modal>
  );
}

export function Catalogue({
  code,
  products,
  saved,
}: {
  code: string;
  products: Product[];
  saved: Saved;
}) {
  const [query, setQuery] = useState('');
  const [editing, setEditing] = useState<Product | 'new'>();
  const [shelf, setShelf] = useState<Product>();
  const results = products.filter((p) =>
    [p.name, p.barcode, p.category].join(' ').toLowerCase().includes(query),
  );
  return (
    <>
      <div className="between desk-toolbar">
        <SearchBox label="Find a product" onChange={setQuery} />
        <button className="primary" onClick={() => setEditing('new')}>
          <Plus />
          Add product
        </button>
      </div>
      {results.length === 0 && (
        <Empty>{query ? 'No matching products.' : 'No products on this shelf yet.'}</Empty>
      )}
      {results.map((product) => {
        const { image, active, stock, offer } = product;
        const available = active && !!stock;
        return (
          <article key={product.barcode} className="desk-record">
            <div className="desk-identity">
              {image != null ? (
                <span
                  className="desk-photo"
                  style={{
                    backgroundPosition: (image % 3) * 50 + '% ' + Math.floor(image / 3) * 50 + '%',
                  }}
                />
              ) : (
                <span className="desk-icon">
                  <Package />
                </span>
              )}
              <div>
                <strong>{product.name}</strong>
                <small>
                  {product.pack} · {product.barcode}
                </small>
              </div>
            </div>
            <span className="desk-place">
              {money(product.price)}
              {offer &&
                Date.parse(offer.expiresAt) > Date.now() &&
                ' · Offer ' + money(offer.price)}
            </span>
            <span className={'desk-badge ' + (available ? 'active' : 'suspended')}>
              {!active ? 'Inactive' : !stock ? 'Out of stock' : stock + ' in stock'}
            </span>
            <div className="row">
              {active && (
                <button
                  className="icon"
                  aria-label={'Show QR for ' + product.name}
                  onClick={() => setShelf(product)}
                >
                  <QrCode />
                </button>
              )}
              <button onClick={() => setEditing(product)}>
                <Pencil />
                Edit
              </button>
            </div>
          </article>
        );
      })}
      {editing && (
        <Editor
          product={editing === 'new' ? undefined : editing}
          saved={saved}
          close={() => setEditing(undefined)}
        />
      )}
      {shelf && <ProductCodes code={code} product={shelf} close={() => setShelf(undefined)} />}
    </>
  );
}
