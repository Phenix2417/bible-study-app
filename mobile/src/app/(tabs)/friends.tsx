import { Redirect } from 'expo-router';

// Friends are in Chat now (as in the web app): requests on top of the chat list, "Add a friend" in its + menu, and
// "Can see my notes" / Remove in each friend's ⋯ in their conversation. Old links to /friends go there.
export default function Friends() {
  return <Redirect href="/chat" />;
}
