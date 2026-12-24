import type {Metadata} from 'next'
import Cockpit from './Cockpit'
import './cockpit.css'
export const metadata:Metadata={title:'Cockpit · Promises',robots:{index:false,follow:false}}
export default function Page(){return <Cockpit/>}
