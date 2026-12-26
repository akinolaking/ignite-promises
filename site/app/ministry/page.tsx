import type {Metadata} from 'next'
import Ministry from './Ministry'
import './ministry.css'
export const metadata:Metadata={title:'Minister inbox · Promises',robots:{index:false,follow:false}}
export default function Page(){return <Ministry/>}
