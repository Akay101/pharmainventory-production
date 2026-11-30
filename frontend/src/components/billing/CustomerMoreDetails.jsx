import { MapPin } from "lucide-react";
import { Input } from "../ui/input";
import { Label } from "../ui/label";
import { GENDERS, ageFrom, todayYmd } from "../../lib/customerDetails";

const field =
  "h-9 text-xs font-semibold rounded-xl border-border bg-background text-foreground shadow-2xs focus-visible:ring-2 focus-visible:ring-primary/30 focus-visible:border-primary";
const bad = "border-red-500 focus-visible:ring-red-500/30 focus-visible:border-red-500";

function Field({ label, error, hint, className = "", children }) {
  return (
    <div className={`space-y-1 ${className}`}>
      <Label className="flex items-center justify-between text-[11px] font-extrabold text-foreground/80">
        <span>{label}</span>
        {hint && !error && <span className="text-[10px] font-semibold text-muted-foreground">{hint}</span>}
      </Label>
      {children}
      {error && <p className="text-[10px] font-semibold text-red-500 leading-tight">{error}</p>}
    </div>
  );
}

// The customer's optional details on a new bill: address, city, pincode, gender,
// date of birth and GSTIN. Filled in from the picked customer; what's typed here
// is saved on the customer with the bill. `errors` comes from customerDetailErrors.
export default function CustomerMoreDetails({ details = {}, onChange, errors = {}, onClose }) {
  const set = (k, max) => (e) => onChange({ ...details, [k]: max ? e.target.value.slice(0, max) : e.target.value });
  const age = ageFrom(details.dob);
  return (
    <div data-testid="customer-more-details" className="mt-3 bg-card border-2 border-border rounded-2xl shadow-md p-3 animate-in fade-in slide-in-from-top-1">
      <div className="flex items-center justify-between mb-2">
        <p className="flex items-center gap-1.5 text-xs font-extrabold text-foreground">
          <MapPin className="h-3.5 w-3.5 text-primary" />
          Customer details
          <span className="text-[10px] font-semibold text-muted-foreground">All optional · saved to the customer with this bill</span>
        </p>
        {onClose && (
          <button type="button" onClick={onClose} className="text-[11px] font-bold text-muted-foreground hover:text-foreground">
            Hide
          </button>
        )}
      </div>
      <div className="flex flex-wrap items-start gap-3">
        <Field label="Address" error={errors.address} className="flex-1 min-w-[220px]">
          <Input data-testid="customer-address" placeholder="House, street, area" value={details.address || ""} onChange={set("address", 300)} className={`${field} ${errors.address ? bad : ""}`} />
        </Field>
        <Field label="City" error={errors.city} className="w-[140px] max-md:w-[calc(50%-0.375rem)]">
          <Input data-testid="customer-city" placeholder="City" value={details.city || ""} onChange={set("city", 60)} className={`${field} ${errors.city ? bad : ""}`} />
        </Field>
        <Field label="Pincode" error={errors.pincode} className="w-[110px] max-md:w-[calc(50%-0.375rem)]">
          <Input
            data-testid="customer-pincode"
            placeholder="6 digits"
            inputMode="numeric"
            value={details.pincode || ""}
            onChange={(e) => onChange({ ...details, pincode: e.target.value.replace(/\D/g, "").slice(0, 6) })}
            className={`${field} font-mono ${errors.pincode ? bad : ""}`}
          />
        </Field>
        <Field label="Gender" error={errors.gender} className="w-[110px] max-md:w-[calc(50%-0.375rem)]">
          <select data-testid="customer-gender" value={details.gender || ""} onChange={set("gender")} className={`${field} w-full border px-2 ${errors.gender ? bad : ""}`}>
            <option value="">—</option>
            {GENDERS.map((g) => (
              <option key={g} value={g}>
                {g}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Date of birth" error={errors.dob} hint={age !== null ? `${age} yrs` : null} className="w-[150px] max-md:w-[calc(50%-0.375rem)]">
          <Input data-testid="customer-dob" type="date" max={todayYmd()} value={details.dob || ""} onChange={set("dob")} className={`${field} ${errors.dob ? bad : ""}`} />
        </Field>
        <Field label="GSTIN" error={errors.gstin} hint="For business buyers" className="w-[190px] max-md:w-full">
          <Input
            data-testid="customer-gstin"
            placeholder="27ABCDE1234F1Z5"
            value={details.gstin || ""}
            onChange={(e) => onChange({ ...details, gstin: e.target.value.replace(/\s/g, "").toUpperCase().slice(0, 15) })}
            className={`${field} font-mono uppercase ${errors.gstin ? bad : ""}`}
          />
        </Field>
      </div>
    </div>
  );
}
