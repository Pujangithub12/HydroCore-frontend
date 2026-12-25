// The "?" button next to Print on the Construction Activities tabs: what the tab is for and the formulas it uses.
import { useState, type ReactNode } from "react";
import { HelpCircle } from "lucide-react";
import Modal from "./Modal";

export default function HelpButton({ title, children }: { title: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button className="btn ghost hw-help-btn" onClick={() => setOpen(true)} aria-label={`Help: ${title}`} title="How this tab works and the formulas it uses">
        <HelpCircle size={17} />
      </button>
      {open && (
        <Modal title={title} onClose={() => setOpen(false)} wide>
          <div className="hw-help">{children}</div>
        </Modal>
      )}
    </>
  );
}

/** One formula: what is worked out, and how. */
function F({ name, children }: { name: string; children: ReactNode }) {
  return (
    <tr>
      <th scope="row">{name}</th>
      <td>{children}</td>
    </tr>
  );
}

function Formulas({ children }: { children: ReactNode }) {
  return (
    <table className="hw-help-table">
      <tbody>{children}</tbody>
    </table>
  );
}

const PAGE = (
  <p>
    <strong>Construction Activities</strong> keeps the site's daily progress records, laid out like the DSR (Daily Site Report) workbook. Choose an area at the
    top (Headworks, Penstock, Powerhouse), then a tab. Headworks has a BOQ progress tab for each structure (Weir, Desander, Gravel Trap); every area has
    Manpower Deployed, Equipment Deployed and Material Inventory. Changes are kept only when you press <strong>Save</strong>; leaving with unsaved changes
    asks first.
  </p>
);

export function WorksHelp({ label, where }: { label: string; where: string }) {
  return (
    <>
      {PAGE}
      <h3>{label} — BOQ &amp; daily physical progress</h3>
      <p>
        {where}: one sheet per month (the tabs above the table). Each row is a Bill of Quantities item; fill in the white cells: item no., description, unit,
        BOQ quantity, rate, the quantity done on each day, and the status. Grey cells are worked out. <strong>+</strong> starts the next month with the same
        items and empty days. Use the buttons under the table to jump to a group of days or to the progress columns.
      </p>
      <h4>Formulas</h4>
      <Formulas>
        <F name="Amount (NRs.)">Quantity × Rate</F>
        <F name="Contract value">Sum of the Amount of every item</F>
        <F name="This Month">Sum of the item's day columns this month</F>
        <F name="Prev. Months">Sum of the item's day columns in every earlier month</F>
        <F name="Cum. Qty">Prev. Months + This Month (red when more than the BOQ quantity)</F>
        <F name="Balance Qty">Quantity − Cum. Qty (never below 0)</F>
        <F name="Weightage %">Item Amount ÷ Contract value</F>
        <F name="Item Prog. %">Cum. Qty ÷ Quantity (at most 100%)</F>
        <F name="Wtd. Prog. %">Weightage % × Item Prog. %</F>
        <F name="Physical progress">Sum of Wtd. Prog. % of every item (the TOTAL row)</F>
        <F name="Average progress">Average Item Prog. % of the items that have a quantity</F>
        <F name="Done">Items with status Completed ÷ items with a description</F>
      </Formulas>
      <h4>Date filter and search</h4>
      <Formulas>
        <F name="From / To">Shows only the day columns of the open month inside the period. The dates may be in either order.</F>
        <F name="Qty in Period">Sum of the item's days between From and To, in every month of the structure</F>
        <F name="Work done in the period">Sum of Qty in Period × Rate, and its share of the contract value</F>
        <F name="Search">
          Shows the rows whose item no. or description has every word typed, in any order. Pick a suggestion (click, or ↑ ↓ and Enter) to go to that row;
          Esc closes the list, Esc again clears the search.
        </F>
      </Formulas>
      <p className="muted">The filter only changes what you see: totals and saved figures always cover the whole month. Print prints the whole month.</p>
    </>
  );
}

const DAILY = (
  <p>
    One sheet per day (the tabs above); pick its date with <strong>Date</strong> next to Print, and every row shows it in the Date column.{" "}
    <strong>+</strong> starts the next day with the same rows, carrying the up-to-date hours over.
  </p>
);

/** The date filter and the search of a daily tab. */
function DailyFilter({ what, period, sum }: { what: string; period: [string, string][]; sum?: [string, string] }) {
  return (
    <>
      <h4>Date filter and search</h4>
      <Formulas>
        <F name="From / To">Shows only the day tabs inside the period (the open day stays). The dates may be in either order.</F>
        {period.map(([name, body]) => (
          <F key={name} name={name}>
            {body}
          </F>
        ))}
        {sum && <F name={sum[0]}>{sum[1]}</F>}
        <F name="Search">
          Shows the rows whose {what} has every word typed, in any order. Pick a suggestion (click, or ↑ ↓ and Enter) to go to that row; Esc closes the
          list, Esc again clears the search.
        </F>
      </Formulas>
      <p className="muted">The filter only changes what you see: the TOTAL row, the saved figures and the printout always cover the whole day.</p>
    </>
  );
}

export function ManpowerHelp({ where }: { where: string }) {
  return (
    <>
      {PAGE}
      <h3>Manpower deployed — {where}</h3>
      <p>The people on site each day, by trade, and the man-hours worked so far.</p>
      {DAILY}
      <h4>Formulas</h4>
      <Formulas>
        <F name="Total Man-Hrs (today)">Persons × Shift Hrs</F>
        <F name="Prev. Cum. Man-Hrs">The same trade's Up-to-Date figure on the day before, unless you type a figure</F>
        <F name="Up-to-Date Man-Hrs">Prev. Cum. Man-Hrs + Total Man-Hrs today</F>
        <F name="TOTAL row">Sum of persons and man-hours of every trade; Shift Hrs is the average</F>
      </Formulas>
      <DailyFilter
        what="category / trade"
        period={[["Man-Hrs in Period", "Sum of the trade's Total Man-Hrs on every day between From and To"]]}
        sum={["Man-hours in the period", "Sum of Man-Hrs in Period of every trade"]}
      />
    </>
  );
}

export function EquipmentHelp({ where }: { where: string }) {
  return (
    <>
      {PAGE}
      <h3>Equipment deployed — {where}</h3>
      <p>The plant and machinery on site each day, how much of the shift it worked, and its condition.</p>
      {DAILY}
      <h4>Formulas</h4>
      <Formulas>
        <F name="Utilization %">Working Hrs ÷ (Working Hrs + Idle / Down Hrs); blank when both are 0</F>
        <F name="Prev. Cum. Working Hrs">The same machine's Up-to-Date figure on the day before, unless you type a figure</F>
        <F name="Up-to-Date Working Hrs">Prev. Cum. Working Hrs + Working Hrs today</F>
        <F name="TOTAL utilization">Total Working Hrs ÷ (total Working + Idle / Down Hrs)</F>
        <F name="Active">Rows with condition Working ÷ all rows</F>
      </Formulas>
      <DailyFilter
        what="equipment / plant description"
        period={[["Working Hrs in Period", "Sum of the machine's Working Hrs on every day between From and To"]]}
        sum={["Utilization in the period", "Working Hrs in the period ÷ (Working + Idle / Down Hrs in the period), all machines"]}
      />
      <p className="muted">Condition colours: Working green, Idle amber, Breakdown red, Under Maintenance blue.</p>
    </>
  );
}

export function InventoryHelp({ where, embedded }: { where?: string; embedded?: boolean }) {
  return (
    <>
      {embedded && PAGE}
      <h3>Material inventory{where ? ` — ${where}` : ""}</h3>
      <p>
        The store's stock of each material, day by day: what came in, what was used at site and what is left. Material names come from one shared list, so
        the same material always has the same name: type to search it, or create a new one.
      </p>
      <p>
        One sheet per day (the tabs above); pick its date with <strong>Date</strong> next to Print, and every row shows it in the Date column.{" "}
        <strong>+</strong> starts the next day with the same materials, and the opening stock can be copied from the day before.
      </p>
      <h4>Formulas</h4>
      <Formulas>
        <F name="Closing balance">Opening stock + Received today − Used at site</F>
        <F name="Monthly Cum. Used">
          The same material's figure on the month's previous sheet + Used at site today (starts again each month), unless you type a figure
        </F>
      </Formulas>
      <DailyFilter
        what="material description"
        period={[
          ["Received in Period", "Sum of the material's Received Today on every day between From and To"],
          ["Used in Period", "Sum of the material's Used at Site on every day between From and To"],
        ]}
      />
    </>
  );
}
