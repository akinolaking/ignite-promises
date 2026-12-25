import type {Metadata} from "next"
import "./globals.css"
import {Providers} from './Providers'
export const metadata:Metadata={
  title:'Promises · Scripture, prayer and worship',
  description:'Check in with how you feel. Find a passage, a prayer and music to spend a little time with God.',
  icons:{icon:'/icon.png'}
}
export default function RootLayout({children}:{children:React.ReactNode}){
 return <html lang="en-GB" data-theme="light"><body><Providers>{children}</Providers></body></html>
}
