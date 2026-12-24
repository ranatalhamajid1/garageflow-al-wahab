import type { Fault } from './model.js';

export interface FaultInfo {
  id: Exclude<Fault, 'none'>;
  label: string;
  urdu: string;
  /** What the drawing is showing. */
  seen: string;
  causes: string;
  /** Whether it is all right to keep driving. */
  drive: string;
  stop: boolean;
  /** Written into the booking form. */
  complaint: string;
}

export const FAULTS: FaultInfo[] = [
  {
    id: 'missing',
    label: 'It jerks',
    urdu: 'گاڑی جھٹکے مارتی ہے',
    seen: 'Cylinder 3 is not firing, so the engine stumbles once in every cycle.',
    causes: 'Often a spark plug, an ignition coil or a blocked injector.',
    drive: 'You can usually drive gently to the workshop. Come soon, because unburnt petrol damages the catalytic converter.',
    stop: false,
    complaint: 'The car jerks and the engine misses.',
  },
  {
    id: 'overheating',
    label: 'It gets too hot',
    urdu: 'انجن گرم ہو جاتا ہے',
    seen: 'The water around the cylinders is boiling and cannot carry the heat away.',
    causes: 'Often low coolant, a stuck thermostat, a radiator fan or the water pump.',
    drive: 'Stop and switch off. Do not open the radiator cap while it is hot.',
    stop: true,
    complaint: 'The engine overheats.',
  },
  {
    id: 'black-smoke',
    label: 'Black smoke',
    urdu: 'کالا دھواں دیتی ہے',
    seen: 'Too much petrol is going in. What does not burn leaves as soot.',
    causes: 'Often a dirty air filter, a leaking injector or a faulty sensor.',
    drive: 'You can drive to the workshop. It will use more petrol than usual.',
    stop: false,
    complaint: 'Black smoke from the exhaust.',
  },
  {
    id: 'blue-smoke',
    label: 'Blue smoke',
    urdu: 'نیلا دھواں دیتی ہے',
    seen: 'Oil is getting past the piston rings and burning with the petrol.',
    causes: 'Often worn piston rings or valve seals.',
    drive: 'Check the oil level before you drive. Top it up if it is low.',
    stop: false,
    complaint: 'Blue smoke from the exhaust, and it uses oil.',
  },
  {
    id: 'knocking',
    label: 'A knocking sound',
    urdu: 'ٹک ٹک کی آواز',
    seen: 'The bearing at the bottom of rod 2 is loose and hits the crank on every turn.',
    causes: 'Often low oil or a worn big-end bearing. A knock only under load can be poor petrol.',
    drive: 'Stop and switch off, then check the oil. A loose bearing can break the engine.',
    stop: true,
    complaint: 'A knocking sound from the engine.',
  },
  {
    id: 'no-start',
    label: 'It will not start',
    urdu: 'سٹارٹ نہیں ہوتی',
    seen: 'The starter turns the engine slowly, but nothing fires.',
    causes: 'Often a weak battery, a loose terminal, the fuel pump or no spark.',
    drive: 'Do not keep cranking. Try for five seconds, then wait a minute.',
    stop: false,
    complaint: 'The engine turns but does not start.',
  },
];

export const faultById = (id: string | null | undefined) => FAULTS.find((f) => f.id === id);
